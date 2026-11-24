import { Icon, Logo, ToastProvider, UiProvider } from "@bite/ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
	NavLink,
	Outlet,
	redirect,
	useLocation,
	useNavigate,
	useNavigation,
	useParams,
	useRevalidator,
} from "react-router";
import { type Command, CommandPalette } from "../components/CommandPalette";
import { FlashToasts } from "../components/FlashToasts";
import {
	LoadingLayer,
	useOwnLoading,
	useRouteLoading,
} from "../components/RouteLoading";
import { SetupCard } from "../components/SetupCard";
import { ShortcutsDialog } from "../components/ShortcutsDialog";
import { SupportBanner } from "../components/SupportBanner";
import { adminGate, saveOrg } from "../lib/account";
import { account, adminApi, isDemo } from "../lib/api";
import { toastNow } from "../lib/flash";
import { loc, savedLang, saveLang, translator } from "../lib/i18n";
import { pausedUntil } from "../lib/location-form";
import {
	currentNav,
	goTarget,
	isTyping,
	type NavGroup,
	navGroups,
	navItems,
} from "../lib/nav";
import { catalogPowers } from "../lib/permissions";
import { loadPlaces } from "../lib/places";
import { rememberLocation, selectedLocationId } from "../lib/selected-location";
import { ShellPrefsContext } from "../lib/shell-prefs";
import { initials } from "../lib/staff-list";
import { applyTheme, nextTheme, savedTheme, type Theme } from "../lib/theme";
import { useSetupGuide } from "../lib/use-setup-guide";
import type { Route } from "./+types/shell";

export async function clientLoader({ request }: Route.ClientLoaderArgs) {
	const api = adminApi();
	let me: Awaited<ReturnType<typeof api.me>>;
	try {
		me = await api.me();
	} catch (e) {
		const url = new URL(request.url);
		const gate = adminGate(e, url.pathname + url.search);
		if (!gate) throw e;
		if (gate.clearOrg) saveOrg(null);
		throw redirect(gate.to);
	}
	const places = await loadPlaces(api);
	return {
		me,
		places,
		locationId: selectedLocationId(places),
		demo: isDemo(),
		lang: savedLang(),
	};
}

const THEME_ICON = { system: "monitor", light: "sun", dark: "moon" } as const;

type Extra = { staff: Command[]; products: Command[] };

export default function Shell({ loaderData }: Route.ComponentProps) {
	const { me, places, demo, lang } = loaderData;
	const t = translator(lang);
	const params = useParams();
	const navigate = useNavigate();
	const location = useLocation();
	const revalidator = useRevalidator();
	const { revalidate: quietRevalidate } = revalidator;
	// Switching branch or language reloads the page's data without a navigation,
	// so it is tracked here to show the same loading as opening a page.
	// Background refreshes use their own revalidate and stay silent.
	const [loud, setLoud] = useState(false);
	const sawLoad = useRef(false);
	const revalidate = useCallback(() => {
		sawLoad.current = false;
		setLoud(true);
		quietRevalidate();
	}, [quietRevalidate]);
	useEffect(() => {
		if (!loud) return;
		if (revalidator.state === "loading") {
			sawLoad.current = true;
			return;
		}
		if (sawLoad.current) {
			setLoud(false);
			return;
		}
		// Never stay stuck if the reload was skipped or finished unseen.
		const id = window.setTimeout(() => setLoud(false), 250);
		return () => window.clearTimeout(id);
	}, [loud, revalidator.state]);
	useOwnLoading();
	const loading = useRouteLoading(loud ? "page" : null);
	const locationId = params.locationId ?? loaderData.locationId;
	const place = places.find((p) => p.id === locationId);
	const items = useMemo(() => navItems(locationId), [locationId]);
	const here = currentNav(items, location.pathname);
	const groups = useMemo(() => navGroups(items), [items]);
	// The group the panel shows: the one picked on the rail in the phone
	// drawer, else the one the current page is in.
	const [peek, setPeek] = useState<NavGroup | null>(null);
	const shown =
		groups.find((g) => g.id === (peek ?? here?.group ?? "home")) ?? groups[0];

	// Setup progress for the card at the panel's foot: one small request,
	// and none at all once the branch has finished the guide.
	const setup = useSetupGuide(locationId, location.pathname);

	const [theme, setTheme] = useState<Theme>(() => savedTheme());
	const [drawer, setDrawer] = useState(false);
	const [palette, setPalette] = useState(false);
	const [keys, setKeys] = useState(false);
	const [extra, setExtra] = useState<Extra | null>(null);

	useEffect(() => saveLang(lang), [lang]);
	useEffect(() => applyTheme(theme), [theme]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: close the drawer whenever the address changes
	useEffect(() => {
		setDrawer(false);
		setPeek(null);
	}, [location.pathname]);
	// ...and as soon as you pick a page, so a slow load isn't hidden behind it.
	const goingTo = useNavigation().location?.pathname;
	useEffect(() => {
		if (goingTo) setDrawer(false);
	}, [goingTo]);

	useEffect(() => {
		const page = here ? t(here.key) : t("overview");
		document.title = `${page} · ${me.org.name}`;
	}, [here, me.org.name, t]);

	useEffect(() => {
		let goUntil = 0;
		const onKey = (e: KeyboardEvent) => {
			if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
				e.preventDefault();
				setPalette((o) => !o);
				return;
			}
			// Single-key shortcuts: never while typing, in a dialog, or with a modifier.
			if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
			if (isTyping(e.target) || document.querySelector("dialog[open]")) return;
			if (goUntil > Date.now()) {
				goUntil = 0;
				const to = goTarget(items, e.key);
				if (to) {
					e.preventDefault();
					navigate(to);
				}
				return;
			}
			if (e.key === "g" || e.key === "G") goUntil = Date.now() + 1500;
			else if (e.key === "?") {
				e.preventDefault();
				setKeys(true);
			} else if (e.key === "/") {
				e.preventDefault();
				setPalette(true);
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [items, navigate]);

	const switchBranch = useCallback(
		(id: string) => {
			rememberLocation(id);
			if (params.locationId)
				navigate(
					location.pathname.replace(
						`/locations/${params.locationId}/`,
						`/locations/${id}/`,
					),
				);
			else revalidate();
		},
		[params.locationId, location.pathname, navigate, revalidate],
	);

	const toggleLang = useCallback(() => {
		saveLang(lang === "en" ? "ar" : "en");
		setExtra(null);
		revalidate();
	}, [lang, revalidate]);

	const signOut = useCallback(async () => {
		await account()
			?.signOut()
			.catch(() => undefined);
		saveOrg(null);
		navigate("/sign-in");
	}, [navigate]);

	const pauseOrders = useCallback(
		async (p: { id: string; name: string }, minutes: number | null) => {
			await adminApi().updateLocation(p.id, {
				ordersPausedUntil: pausedUntil(minutes),
			});
			toastNow(
				t(minutes ? "paused_toast" : "resumed_toast", { branch: p.name }),
				minutes ? "warning" : "success",
			);
			// Already confirmed by the toast: refresh quietly.
			quietRevalidate();
		},
		[t, quietRevalidate],
	);

	// Staff and products for the palette, fetched the first time it opens.
	useEffect(() => {
		if (!palette || extra) return;
		let gone = false;
		const api = adminApi();
		Promise.all([
			api.staff().catch(() => []),
			api.menu().catch(() => null),
		]).then(([staff, menu]) => {
			if (gone) return;
			setExtra({
				staff: staff
					.filter((s) => s.isActive)
					.map((s) => ({
						id: `staff-${s.id}`,
						label: s.displayName,
						keywords: s.email ? [s.email] : [],
						group: t("staff"),
						icon: "user",
						run: () => navigate(`/staff/${s.id}`),
					})),
				products: (menu?.products ?? [])
					.filter((p) => !p.archivedAt)
					.map((p) => ({
						id: `product-${p.id}`,
						label: loc(p.name, lang),
						keywords: [p.name.en, p.name.ar ?? ""],
						group: t("palette_products"),
						icon: "bag",
						run: () => navigate(`/menu/products/${p.id}`),
					})),
			});
		});
		return () => {
			gone = true;
		};
	}, [palette, extra, lang, navigate, t]);

	const commands = useMemo<Command[]>(() => {
		const catalog = catalogPowers(me);
		const pages: Command[] = [
			...items.map((i) => ({
				id: `page-${i.to}`,
				label: t(i.key),
				hint: i.go ? `G ${i.go.toUpperCase()}` : undefined,
				group: t("palette_pages"),
				icon: i.icon,
				run: () => navigate(i.to),
			})),
			{
				id: "page-account",
				label: t("account"),
				hint: "G A",
				group: t("palette_pages"),
				icon: "user",
				run: () => navigate("/account"),
			},
		];
		const branches: Command[] = places.map((p) => ({
			id: `branch-${p.id}`,
			label: t("switch_to_branch", { name: p.name }),
			keywords: [p.name],
			hint: p.id === locationId ? t("current_branch") : undefined,
			group: t("palette_branches"),
			icon: "store",
			run: () => switchBranch(p.id),
		}));
		const actions: (Command | false)[] = [
			{
				id: "act-person",
				label: t("ap_title"),
				keywords: ["staff", "pin", "invite", "employee", "موظف"],
				group: t("palette_actions"),
				icon: "plus",
				run: () => navigate("/staff/new"),
			},
			!!place && {
				id: "act-tablet",
				label: t("dv_add"),
				keywords: ["device", "pair", "connect", "ipad", "جهاز"],
				group: t("palette_actions"),
				icon: "tablet",
				run: () => navigate("/devices"),
			},
			catalog.canEditMenu && {
				id: "act-product",
				label: t("new_product"),
				group: t("palette_actions"),
				icon: "plus",
				run: () => navigate("/menu/products/new"),
			},
			!!place && {
				id: "act-pause",
				label: t("palette_pause", { branch: place.name }),
				keywords: ["pause", "busy", "kitchen", "إيقاف"],
				group: t("palette_actions"),
				icon: "clock",
				run: () => pauseOrders(place, 30),
			},
			!!place && {
				id: "act-resume",
				label: t("palette_resume", { branch: place.name }),
				keywords: ["resume", "open", "استئناف"],
				group: t("palette_actions"),
				icon: "refresh",
				run: () => pauseOrders(place, null),
			},
			{
				id: "act-theme",
				label: t("theme_set", { name: t(`theme_${nextTheme(theme)}`) }),
				keywords: [t("theme")],
				group: t("palette_actions"),
				icon: THEME_ICON[nextTheme(theme)],
				run: () => setTheme(nextTheme(theme)),
			},
			{
				id: "act-keys",
				label: t("keys_title"),
				keywords: ["keyboard", "shortcuts", "اختصارات"],
				hint: "?",
				group: t("palette_actions"),
				icon: "key",
				run: () => setKeys(true),
			},
			{
				id: "act-lang",
				label: t("switch_language"),
				keywords: ["arabic", "english", "عربي", "language", "اللغة"],
				group: t("palette_actions"),
				icon: "globe",
				run: toggleLang,
			},
			!demo && {
				id: "act-out",
				label: t("sign_out"),
				group: t("palette_actions"),
				icon: "logout",
				run: signOut,
			},
		];
		return [
			...pages,
			...branches,
			...actions.filter((a): a is Command => a !== false),
			...(extra?.staff ?? []),
			...(extra?.products ?? []),
		];
	}, [
		items,
		places,
		locationId,
		me,
		theme,
		demo,
		extra,
		place,
		pauseOrders,
		t,
		navigate,
		switchBranch,
		toggleLang,
		signOut,
	]);

	const prefs = useMemo(
		() => ({ theme, setTheme, toggleLang }),
		[theme, toggleLang],
	);
	const role = me.member.orgRole;
	const mac =
		typeof navigator !== "undefined" && /Mac|iP/.test(navigator.platform);

	return (
		<UiProvider lang={lang}>
			<ToastProvider>
				<FlashToasts />
				<div className="app" data-drawer={drawer ? "open" : undefined}>
					<header className="mobilebar">
						<button
							type="button"
							className="icon-btn"
							aria-label={t("open_nav")}
							aria-expanded={drawer}
							aria-controls="sidebar"
							onClick={() => setDrawer(true)}
						>
							<Icon name="menu-lines" />
						</button>
						<span className="mobilebar__title">
							{here ? t(here.key) : me.org.name}
						</span>
						<button
							type="button"
							className="icon-btn"
							aria-label={t("search_anything")}
							onClick={() => setPalette(true)}
						>
							<Icon name="search" />
						</button>
					</header>
					<button
						type="button"
						className="scrim"
						aria-label={t("close_nav")}
						tabIndex={-1}
						onClick={() => setDrawer(false)}
					/>
					<aside className="sidebar" id="sidebar">
						<nav className="rail" aria-label={t("nav_group_label")}>
							<Logo height={18} className="rail__logo" />
							{groups.map((g) => (
								<NavLink
									key={g.id}
									to={g.first.to}
									end={g.first.end ?? false}
									className={() =>
										`rail__item${shown?.id === g.id ? " active" : ""}`
									}
									aria-current={
										here?.group === g.id && !peek ? "true" : undefined
									}
									onClick={(e) => {
										// In the phone drawer, show the group's pages first.
										if (window.matchMedia("(max-width: 900px)").matches) {
											e.preventDefault();
											setPeek(g.id);
										}
									}}
								>
									<Icon name={g.icon} className="rail__ico" />
									<span>{t(g.label)}</span>
								</NavLink>
							))}
						</nav>
						<div className="panel">
							<div className="sidebar__brand">
								<span className="sidebar__org" title={me.org.name}>
									{me.org.name}
								</span>
								{!demo && (
									<NavLink
										className="icon-btn icon-btn--sm"
										to="/orgs?switch=1"
										aria-label={t("switch_business")}
										title={t("switch_business")}
									>
										<Icon name="chevrons-updown" />
									</NavLink>
								)}
							</div>
							{places.length > 0 && (
								<label className="branch-switch">
									<Icon name="store" className="branch-switch__icon" />
									<span className="branch-switch__text">
										<span className="branch-switch__label">{t("branch")}</span>
										<span className="branch-switch__name">
											{place?.name ?? "—"}
										</span>
									</span>
									{places.length > 1 && (
										<Icon
											name="chevrons-updown"
											className="branch-switch__chev"
										/>
									)}
									<select
										value={locationId}
										disabled={places.length < 2}
										aria-label={t("branch")}
										onChange={(e) => switchBranch(e.target.value)}
									>
										{places.map((l) => (
											<option key={l.id} value={l.id}>
												{l.name}
											</option>
										))}
									</select>
								</label>
							)}
							<button
								type="button"
								className="search-btn"
								onClick={() => setPalette(true)}
							>
								<Icon name="search" />
								<span>{t("search_short")}</span>
								<kbd>{mac ? "⌘K" : "Ctrl K"}</kbd>
							</button>
							{shown && (
								<nav className="sidenav" aria-label={t(shown.label)}>
									<span className="sidenav__label">{t(shown.label)}</span>
									{shown.items.map((i) => (
										<NavLink
											key={i.key}
											to={i.to}
											end={i.end ?? false}
											className={() =>
												here?.key === i.key ? "active" : undefined
											}
											aria-current={here?.key === i.key ? "page" : undefined}
										>
											<Icon name={i.icon} className="nav-ico" />
											<span>{t(i.key)}</span>
										</NavLink>
									))}
								</nav>
							)}
							{locationId && (setup.steps || setup.failed) && (
								<SetupCard
									key={location.pathname}
									steps={setup.steps}
									failed={setup.failed}
									onRetry={setup.retry}
									title={
										place
											? t("setup_chip", { branch: place.name })
											: t("setup_guide")
									}
									t={t}
								/>
							)}
							<div className="sidebar__foot">
								<NavLink to="/account" className="me-chip" title={t("account")}>
									<span className="avatar" aria-hidden="true">
										{initials(me.member.displayName)}
									</span>
									<span className="me-chip__text">
										<span className="me-chip__name">
											{me.member.displayName}
										</span>
										<span className="me-chip__role">
											{t(`role_${role}_short`)}
										</span>
									</span>
								</NavLink>
								<div className="foot-actions">
									<button
										type="button"
										className="icon-btn"
										onClick={() => setTheme(nextTheme(theme))}
										aria-label={t("theme_set", { name: t(`theme_${theme}`) })}
										title={t("theme_set", { name: t(`theme_${theme}`) })}
									>
										<Icon name={THEME_ICON[theme]} />
									</button>
									<button
										type="button"
										className="icon-btn lang-btn"
										lang={lang === "en" ? "ar" : "en"}
										onClick={toggleLang}
										aria-label={t("switch_language")}
										title={t("switch_language")}
									>
										{lang === "en" ? "ع" : "EN"}
									</button>
									{!demo && (
										<button
											type="button"
											className="icon-btn"
											onClick={signOut}
											aria-label={t("sign_out")}
											title={t("sign_out")}
										>
											<Icon name="logout" />
										</button>
									)}
								</div>
							</div>
						</div>
					</aside>
					<div className="main">
						{demo && <p className="demo">{t("demo_banner")}</p>}
						{me.support && (
							<SupportBanner
								orgId={me.org.id}
								orgName={me.org.name}
								lang={lang}
							/>
						)}
						<LoadingLayer state={loading} scope="shell" lang={lang} t={t} />
						<main
							className="content"
							aria-busy={loading.phase !== "idle" || undefined}
							data-pending={
								loading.phase !== "idle" && loading.kind === "page"
									? ""
									: undefined
							}
						>
							<ShellPrefsContext value={prefs}>
								<Outlet />
							</ShellPrefsContext>
						</main>
					</div>
					<CommandPalette
						open={palette}
						onClose={() => setPalette(false)}
						commands={commands}
						t={t}
					/>
					<ShortcutsDialog
						open={keys}
						onClose={() => setKeys(false)}
						items={items}
						mac={mac}
						t={t}
					/>
				</div>
			</ToastProvider>
		</UiProvider>
	);
}
