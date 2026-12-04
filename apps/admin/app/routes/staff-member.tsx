import { Dialog, Icon } from "@bite/ui";
import { useEffect, useRef, useState } from "react";
import {
	data,
	Form,
	Link,
	redirect,
	useFetcher,
	useNavigation,
	useSearchParams,
	useSubmit,
} from "react-router";
import { PinHandover } from "../components/PinHandover";
import { Roles, SignIn } from "../components/StaffBadges";
import { adminApi } from "../lib/api";
import { AdminApiError } from "../lib/api-types";
import type { AdminStaff, InviteStaffResponse } from "../lib/contracts";
import { flash } from "../lib/flash";
import { type MessageKey, savedLang, translator } from "../lib/i18n";
import { staffPowers } from "../lib/permissions";
import { loadPlaces } from "../lib/places";
import {
	inviteLink,
	LOCATION_ROLES,
	mergeRoles,
	PIN,
	parseNewStaff,
	parseRoles,
} from "../lib/staff-form";
import { initials, randomPin, weakPin } from "../lib/staff-list";
import { useShell } from "../lib/use-shell";
import type { Route } from "./+types/staff-member";

type Errors = Record<
	string,
	{ key: MessageKey; params?: Record<string, string | number> }
>;

export async function clientLoader({ params }: Route.ClientLoaderArgs) {
	if (params.staffId === "new") return { member: undefined };
	const member = (await adminApi().staff()).find(
		(s) => s.id === params.staffId,
	);
	if (!member) throw data(null, { status: 404 });
	return { member };
}

const invited = (r: InviteStaffResponse) => ({
	invite: {
		name: r.staff.displayName,
		link: inviteLink(r.inviteToken, window.location.origin),
		expiresAt: r.expiresAt,
	},
});

export async function clientAction({
	request,
	params,
}: Route.ClientActionArgs) {
	const form = await request.formData();
	const api = adminApi();
	const visible = (await loadPlaces(api)).map((p) => p.id);
	const intent = String(form.get("intent") ?? "save");
	const t = translator(savedLang());
	const name = String(form.get("displayName") ?? "").trim();
	try {
		if (params.staffId === "new") {
			const parsed = parseNewStaff(form, visible);
			if (!parsed.ok) return { errors: parsed.errors as Errors };
			const { kind, ...body } = parsed.value;
			if (kind === "invite" && "email" in body)
				return invited(await api.inviteStaff(body));
			if ("pin" in body) {
				if (weakPin(body.pin))
					return { errors: { pin: { key: "pin_weak" } } as Errors };
				await api.createPinStaff(body);
				flash(t("staff_added", { name: body.displayName }));
			}
			return redirect("/staff");
		}
		const id = params.staffId;
		if (intent === "deactivate") {
			await api.deactivateStaff(id);
			flash(t("staff_deactivated", { name }), "neutral");
			return redirect("/staff");
		}
		if (intent === "reactivate") {
			await api.reactivateStaff(id);
			flash(t("staff_reactivated", { name }));
			return redirect(`/staff/${id}`);
		}
		if (intent === "reissue") {
			try {
				return invited(await api.reissueInvite(id));
			} catch (e) {
				if (e instanceof AdminApiError && e.status === 409)
					return { errors: { invite: { key: "invite_accepted" } } as Errors };
				throw e;
			}
		}
		if (intent === "resetPin") {
			const pin = String(form.get("pin") ?? "").trim();
			if (!PIN.test(pin))
				return { errors: { pin: { key: "invalid_pin" } } as Errors };
			if (weakPin(pin))
				return { errors: { pin: { key: "pin_weak" } } as Errors };
			await api.resetPin(id, pin);
			return { pinReset: true };
		}
		const current = (await api.staff()).find((s) => s.id === id);
		if (!current) throw data(null, { status: 404 });
		const displayName = String(form.get("displayName") ?? "").trim();
		if (!displayName || displayName.length > 80)
			return { errors: { displayName: { key: "required_field" } } as Errors };
		const orgRole = form.get("orgRole");
		await api.updateStaff(id, {
			displayName,
			...(current.orgRole !== "owner" &&
			(orgRole === "admin" || orgRole === "staff")
				? { orgRole }
				: {}),
			locations: mergeRoles(
				current.locations,
				parseRoles(form, visible),
				visible,
			),
		});
		flash(t("staff_saved", { name: displayName }));
		return redirect("/staff");
	} catch (e) {
		if (e instanceof AdminApiError && e.status === 409)
			return { errors: { email: { key: "email_taken" } } as Errors };
		if (e instanceof AdminApiError && e.status < 500)
			return { errors: { form: { key: "save_failed" } } as Errors };
		throw e;
	}
}

export default function StaffMember({
	loaderData,
	actionData,
}: Route.ComponentProps) {
	const { member } = loaderData;
	const [search] = useSearchParams();
	const kind = member
		? "edit"
		: search.get("kind") === "invite"
			? "invite"
			: "pin";
	const { t, me, places, locationId } = useShell();
	const powers = staffPowers(me);
	const editable = !member || powers.canEdit(member);
	const nav = useNavigation();
	const busy = nav.state !== "idle";
	const errors: Errors =
		actionData && "errors" in actionData ? (actionData.errors ?? {}) : {};
	const err = (k: string) => {
		const e = errors[k];
		return e ? (
			<span className="error small" role="alert">
				{t(e.key, e.params)}
			</span>
		) : null;
	};
	const [orgRole, setOrgRole] = useState(member?.orgRole ?? "staff");
	const title = member
		? member.displayName
		: kind === "invite"
			? t("invite_manager")
			: t("add_pin_staff");

	const invite =
		actionData && "invite" in actionData ? actionData.invite : undefined;
	if (invite && !member)
		return (
			<>
				<div className="page-head">
					<h1>{t("invite_ready_title", { name: invite.name })}</h1>
				</div>
				<InviteCard invite={invite} />
				<div className="form-actions">
					<Link className="btn btn--primary" to="/staff">
						{t("done")}
					</Link>
				</div>
			</>
		);

	return (
		<>
			<Link to="/staff" className="back-link">
				<Icon name="chevron-back" />
				{t("staff")}
			</Link>
			<div className="page-head">
				<div className="person-head">
					{member && (
						<span className="avatar avatar--lg" aria-hidden="true">
							{initials(member.displayName)}
						</span>
					)}
					<div>
						<h1>{title}</h1>
						{member?.email && (
							<p className="muted small page-sub" dir="ltr">
								{member.email}
							</p>
						)}
						{member && (
							<div className="person-head__badges">
								<Roles
									s={member}
									names={new Map(places.map((p) => [p.id, p.name]))}
									current={locationId}
									t={t}
								/>
								<SignIn s={member} t={t} />
							</div>
						)}
					</div>
				</div>
			</div>
			{kind !== "edit" && (
				<p className="muted">
					{kind === "invite" ? t("invite_hint") : t("pin_staff_hint")}
				</p>
			)}
			{!editable && <p className="card muted">{t("cant_edit_member")}</p>}
			{editable && member && !member.isActive && (
				<Form method="post" className="card notice-row">
					<input type="hidden" name="intent" value="reactivate" />
					<input type="hidden" name="displayName" value={member.displayName} />
					<span>
						<strong>{t("staff_off_title")}</strong>
						<span className="muted small">{t("staff_off_hint")}</span>
					</span>
					<button type="submit" className="btn btn--primary" disabled={busy}>
						{t("reactivate")}
					</button>
				</Form>
			)}
			{editable && (
				<Form method="post" className="card form" key={member?.id ?? kind}>
					<input type="hidden" name="kind" value={kind} />
					{err("form")}
					<div className="grid2">
						<label>
							{t("name")}
							<input
								name="displayName"
								className="input"
								defaultValue={member?.displayName ?? ""}
								required
								maxLength={80}
							/>
							{err("displayName")}
						</label>
						{kind === "invite" && (
							<label>
								{t("email")}
								<input
									name="email"
									type="email"
									className="input"
									dir="ltr"
									required
								/>
								{err("email")}
							</label>
						)}
						{member?.email && (
							<label>
								{t("email")}
								<input
									className="input"
									dir="ltr"
									value={member.email}
									readOnly
									disabled
								/>
							</label>
						)}
						{kind === "pin" && (
							<div className="field">
								<span>{t("pin")}</span>
								<PinInput label={t("pin")} />
								<span className="muted small">{t("pin_hint")}</span>
								{err("pin")}
							</div>
						)}
						{((kind === "invite" && powers.canSetOrgRole) ||
							(member && powers.canChangeOrgRoleOf(member))) && (
							<label>
								{t("org_access")}
								<select
									name="orgRole"
									className="input"
									value={orgRole}
									onChange={(e) =>
										setOrgRole(e.currentTarget.value as AdminStaff["orgRole"])
									}
								>
									<option value="staff">{t("org_staff")}</option>
									{(powers.canGrantAdmin || orgRole === "admin") && (
										<option value="admin">{t("org_admin")}</option>
									)}
								</select>
							</label>
						)}
					</div>
					{orgRole === "owner" || orgRole === "admin" ? (
						<p className="muted small">{t("admin_all_locations")}</p>
					) : (
						<RolePicker member={member} grantable={powers.grantable} />
					)}
					{err("locations")}
					<div className="form-actions">
						<button type="submit" className="btn btn--primary" disabled={busy}>
							{busy
								? t("saving")
								: kind === "invite"
									? t("send_invite")
									: member
										? t("save_details")
										: t("save")}
						</button>
						{member && member.orgRole !== "owner" && member.isActive && (
							<Deactivate member={member} busy={busy} />
						)}
					</div>
				</Form>
			)}
			{editable && member?.isActive && member.email && <Reissue />}
			{editable && member?.isActive && <TabletPin member={member} />}
		</>
	);
}

function RolePicker({
	member,
	grantable,
}: {
	member: AdminStaff | undefined;
	grantable: readonly string[];
}) {
	const { t, places } = useShell();
	const current = new Map(
		(member?.locations ?? []).map((l) => [l.locationId, l.role]),
	);
	const [picked, setPicked] = useState<Map<string, string>>(
		() => new Map(current),
	);
	return (
		<fieldset className="fieldset role-matrix">
			<legend>{t("location_access")}</legend>
			{places.map((p) => {
				const roles = LOCATION_ROLES.filter(
					(r) => grantable.includes(r) || current.get(p.id) === r,
				);
				return (
					<div key={p.id} className="role-matrix__row">
						<span className="role-matrix__place">{p.name}</span>
						<fieldset className="seg seg--set">
							<legend className="sr-only">{p.name}</legend>
							{(["", ...roles] as const).map((r) => (
								<label
									key={r || "none"}
									className="seg__btn seg__radio"
									title={r ? t(`role_desc_${r}`) : undefined}
								>
									<input
										type="radio"
										name={`role:${p.id}`}
										value={r}
										defaultChecked={(current.get(p.id) ?? "") === r}
										onChange={() => setPicked((m) => new Map(m).set(p.id, r))}
									/>
									{r ? t(`role_${r}`) : t("no_access")}
								</label>
							))}
						</fieldset>
						<span className="role-matrix__desc muted small">
							{picked.get(p.id)
								? t(
										`role_desc_${picked.get(p.id) as (typeof LOCATION_ROLES)[number]}`,
									)
								: t("no_access_desc", { place: p.name })}
						</span>
					</div>
				);
			})}
		</fieldset>
	);
}

/** PIN box with a Generate button that fills in a hard-to-guess PIN. */
function PinInput({ label }: { label: string }) {
	const { t } = useShell();
	const [pin, setPin] = useState("");
	return (
		<span className="pin-input">
			<input
				name="pin"
				aria-label={label}
				className="input"
				inputMode="numeric"
				autoComplete="off"
				dir="ltr"
				pattern="\d{4,8}"
				maxLength={8}
				required
				value={pin}
				onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
			/>
			<button type="button" className="btn" onClick={() => setPin(randomPin())}>
				<Icon name="refresh" />
				{t("pin_generate")}
			</button>
			{pin.length >= 4 && weakPin(pin) && (
				<span className="warn-text small">{t("pin_weak")}</span>
			)}
		</span>
	);
}

/** Asks first, in a dialog, then submits the deactivate intent. */
function Deactivate({ member, busy }: { member: AdminStaff; busy: boolean }) {
	const { t } = useShell();
	const [open, setOpen] = useState(false);
	const submit = useSubmit();
	return (
		<>
			<button
				type="button"
				className="btn btn--danger"
				disabled={busy}
				onClick={() => setOpen(true)}
			>
				{t("deactivate")}
			</button>
			<Dialog
				open={open}
				onClose={() => setOpen(false)}
				title={t("deactivate_title", { name: member.displayName })}
				footer={
					<div className="actions-row">
						<button
							type="button"
							className="btn"
							onClick={() => setOpen(false)}
						>
							{t("cancel")}
						</button>
						<button
							type="button"
							className="btn btn--danger"
							onClick={() => {
								setOpen(false);
								submit(
									{ intent: "deactivate", displayName: member.displayName },
									{ method: "post" },
								);
							}}
						>
							{t("deactivate")}
						</button>
					</div>
				}
			>
				<p>{t("deactivate_confirm", { name: member.displayName })}</p>
			</Dialog>
		</>
	);
}

type Invite = { name: string; link: string; expiresAt: string };

/** The link is shown once: copy it, or hand it to the phone's share sheet. */
function InviteCard({ invite }: { invite: Invite }) {
	const { t, lang } = useShell();
	const [copied, setCopied] = useState(false);
	const expires = new Date(invite.expiresAt).toLocaleDateString(
		lang === "ar" ? "ar-OM" : "en-GB",
		{ dateStyle: "medium", numberingSystem: "latn" },
	);
	const share = typeof navigator !== "undefined" && "share" in navigator;
	return (
		<div className="token" role="status">
			<strong>{t("invite_link_title")}</strong>
			<p className="small">{t("invite_link_hint", { date: expires })}</p>
			<code dir="ltr">{invite.link}</code>
			<div className="actions-row">
				<button
					type="button"
					className="btn"
					onClick={() => {
						navigator.clipboard?.writeText(invite.link).then(
							() => setCopied(true),
							() => setCopied(false),
						);
					}}
				>
					{copied ? t("copied") : t("copy")}
				</button>
				{share && (
					<button
						type="button"
						className="btn"
						onClick={() => {
							navigator
								.share({ title: t("invite_share_title"), url: invite.link })
								.catch(() => undefined);
						}}
					>
						{t("share")}
					</button>
				)}
			</div>
		</div>
	);
}

/** Lost or expired link: issue a new one. The old link stops working. */
function Reissue() {
	const { t } = useShell();
	const fetcher = useFetcher<typeof clientAction>();
	const d = fetcher.state === "idle" ? fetcher.data : undefined;
	const invite =
		d && typeof d === "object" && "invite" in d ? d.invite : undefined;
	const error =
		d && typeof d === "object" && "errors" in d ? d.errors?.invite : undefined;
	if (invite) return <InviteCard invite={invite} />;
	return (
		<fetcher.Form method="post" className="card form inline-form">
			<input type="hidden" name="intent" value="reissue" />
			<div className="inline-form__head">
				<h2>{t("reissue_title")}</h2>
				<span className="muted small">{t("reissue_hint")}</span>
			</div>
			<button type="submit" className="btn" disabled={fetcher.state !== "idle"}>
				{t("reissue_invite")}
			</button>
			{error && (
				<span className="error small" role="alert">
					{t(error.key)}
				</span>
			)}
		</fetcher.Form>
	);
}

/**
 * Pick a PIN in its own dialog, with its own Cancel and Save, so the page's
 * Save button never looks like it saves the PIN. Starts with a generated PIN,
 * in the same box "Add a person" uses.
 */
function PinDialog({
	open,
	name,
	busy,
	error,
	onClose,
	onSave,
}: {
	open: boolean;
	name: string;
	busy: boolean;
	error: MessageKey | undefined;
	onClose: () => void;
	onSave: (pin: string) => void;
}) {
	const { t } = useShell();
	const [pin, setPin] = useState("");
	// A fresh PIN each time it opens; nothing kept once it closes.
	useEffect(() => setPin(open ? randomPin() : ""), [open]);
	const weak = pin.length >= 4 && weakPin(pin);
	const valid = PIN.test(pin) && !weak;
	return (
		<Dialog
			open={open}
			onClose={onClose}
			title={t("pin_dialog_title", { name })}
			footer={
				<div className="actions-row">
					<button type="button" className="btn" onClick={onClose}>
						{t("cancel")}
					</button>
					<button
						type="button"
						className="btn btn--primary"
						disabled={!valid || busy}
						onClick={() => onSave(pin)}
					>
						{busy ? t("saving") : t("save_pin")}
					</button>
				</div>
			}
		>
			<form
				className="pin-pick"
				onSubmit={(e) => {
					e.preventDefault();
					if (valid && !busy) onSave(pin);
				}}
			>
				<div className="ap-pin">
					<input
						aria-label={t("pin")}
						className="input ap-pin__input"
						inputMode="numeric"
						autoComplete="off"
						dir="ltr"
						maxLength={8}
						value={pin}
						onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
					/>
					<button
						type="button"
						className="btn"
						onClick={() => setPin(randomPin())}
					>
						<Icon name="refresh" />
						{t("ap_pin_new")}
					</button>
				</div>
				<span className="muted small">{t("ap_pin_hint")}</span>
				{weak ? (
					<span className="warn-text small">{t("pin_weak")}</span>
				) : (
					error && (
						<span className="error small" role="alert">
							{t(error)}
						</span>
					)
				)}
			</form>
		</Dialog>
	);
}

/**
 * Whether they have a PIN, and a button to change it. The new PIN is picked
 * in PinDialog and then shown once on the same hand-over as "Add a person".
 */
function TabletPin({ member }: { member: AdminStaff }) {
	const { t } = useShell();
	const fetcher = useFetcher<typeof clientAction>();
	const [step, setStep] = useState<"idle" | "pick" | "done">("idle");
	const [pin, setPin] = useState("");
	const [error, setError] = useState<MessageKey>();
	// Set while a save is on its way, so an old answer is never read twice.
	const waiting = useRef(false);
	const d = fetcher.state === "idle" ? fetcher.data : undefined;
	useEffect(() => {
		if (!waiting.current || !d || typeof d !== "object") return;
		waiting.current = false;
		if ("pinReset" in d) setStep("done");
		else if ("errors" in d) setError(d.errors?.pin?.key ?? "save_failed");
	}, [d]);
	// The PIN is only held while the hand-over is open.
	const close = () => {
		setStep("idle");
		setPin("");
	};
	return (
		<section className="card pin-row">
			<span className="pin-row__icon" aria-hidden="true">
				<Icon name="key" />
			</span>
			<div className="pin-row__text">
				<h2>{t("tablet_pin_title")}</h2>
				<span className="muted small">{t("tablet_pin_hint")}</span>
			</div>
			<span
				className={`pin-row__state${member.hasPin ? "" : " pin-row__state--none"}`}
			>
				{member.hasPin ? t("pin_is_set") : t("no_pin_yet")}
			</span>
			<button
				type="button"
				className="btn"
				onClick={() => {
					setError(undefined);
					setStep("pick");
				}}
			>
				{member.hasPin ? t("change_pin") : t("create_pin")}
			</button>
			<PinDialog
				open={step === "pick"}
				name={member.displayName}
				busy={fetcher.state !== "idle"}
				error={error}
				onClose={() => setStep("idle")}
				onSave={(p) => {
					setPin(p);
					setError(undefined);
					waiting.current = true;
					fetcher.submit({ intent: "resetPin", pin: p }, { method: "post" });
				}}
			/>
			<Dialog open={step === "done"} onClose={close} title={t("pin_saved")}>
				{step === "done" && (
					<div className="ap-ready pin-handover" role="status">
						<span className="dv-connected__check" aria-hidden="true">
							<Icon name="check" size={40} />
						</span>
						<h3>{t("ap_ready_title", { name: member.displayName })}</h3>
						<PinHandover pin={pin} t={t} />
						<button type="button" className="btn btn--primary" onClick={close}>
							<Icon name="check" />
							{t("pin_told_them")}
						</button>
					</div>
				)}
			</Dialog>
		</section>
	);
}
