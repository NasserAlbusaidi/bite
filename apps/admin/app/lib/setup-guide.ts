import {
	type AdminDevice,
	type AdminLocationSettings,
	type AdminMenu,
	type AdminStaff,
	SetupStatus,
} from "./contracts";

export type GuideStepKey =
	| "details"
	| "hours"
	| "vat"
	| "menu"
	| "team"
	| "till"
	| "kitchen"
	| "qr";

export type GuideStep = {
	key: GuideStepKey;
	done: boolean;
	/** Nice to have: doesn't hold back "ready to sell". */
	optional: boolean;
	to: string;
};

/**
 * What the guide can tell from data, as yes/no. The API answers the same
 * shape from one small read (GET /locations/:id/setup); pages that already
 * hold the menu, staff and devices work it out here instead.
 */
export function setupFacts(input: {
	location: AdminLocationSettings;
	menu: AdminMenu;
	staff: readonly AdminStaff[];
	devices: readonly AdminDevice[];
}): SetupStatus {
	const { location: l, menu, staff, devices } = input;
	const live = devices.filter((d) => !d.revokedAt);
	const floor = staff.filter(
		(s) =>
			s.isActive &&
			s.hasPin &&
			s.orgRole === "staff" &&
			s.locations.some((x) => x.locationId === l.id),
	);
	return {
		details: !!l.address && !!l.phone,
		hours:
			!!l.businessHours &&
			Object.values(l.businessHours).some((r) => (r?.length ?? 0) > 0),
		vat: l.taxBps === 0 || !!l.vatNumber,
		menu: menu.products.some((p) => !p.archivedAt),
		team: floor.length > 0,
		// Connected, not just added: an added till nobody typed the code into
		// can't sell anything yet.
		till: live.some((d) => d.kind === "pos" && !!d.lastSeenAt),
		kitchen: live.some((d) => d.kind === "kds" && !!d.lastSeenAt),
	};
}

/**
 * Everything between a new branch and a smooth first day. Steps the data
 * can't tell (printing the QR card) are ticked by hand and remembered per
 * browser.
 */
export function guideSteps(
	locationId: string,
	status: SetupStatus,
	ticked: ReadonlySet<GuideStepKey>,
): GuideStep[] {
	const base = `/locations/${locationId}/settings`;
	return [
		{
			key: "details",
			done: status.details,
			optional: false,
			to: `${base}#details`,
		},
		{ key: "hours", done: status.hours, optional: false, to: `${base}#hours` },
		{ key: "vat", done: status.vat, optional: false, to: `${base}#tax` },
		{ key: "menu", done: status.menu, optional: false, to: "/menu" },
		{ key: "team", done: status.team, optional: false, to: "/staff/new" },
		{ key: "till", done: status.till, optional: false, to: "/devices" },
		{ key: "kitchen", done: status.kitchen, optional: true, to: "/devices" },
		{ key: "qr", done: ticked.has("qr"), optional: true, to: `${base}#qr` },
	];
}

export function setupGuide(input: {
	location: AdminLocationSettings;
	menu: AdminMenu;
	staff: readonly AdminStaff[];
	devices: readonly AdminDevice[];
	ticked: ReadonlySet<GuideStepKey>;
}): GuideStep[] {
	return guideSteps(input.location.id, setupFacts(input), input.ticked);
}

/** Every step done, optional ones too: the sidebar card has nothing to show. */
export const guideFinished = (steps: readonly GuideStep[]) =>
	steps.every((s) => s.done);

/**
 * Whether the sidebar still has to ask the server about a branch: yes until
 * this browser has seen every step done. The setup page re-saves the status
 * from its own data, so a step that comes undone later is picked up there.
 */
export function needsCheck(locationId: string): boolean {
	const known = savedStatus(locationId);
	return (
		!known ||
		!guideFinished(guideSteps(locationId, known, tickedSteps(locationId)))
	);
}

/** Fired on this window when a branch's saved progress or ticks change. */
export const GUIDE_EVENT = "bite:setup-guide";
const changed = () => {
	if (typeof window !== "undefined")
		window.dispatchEvent(new Event(GUIDE_EVENT));
};

const statusKey = (locationId: string) =>
	`bite.admin.guide-status.${locationId}`;
// Private mode can't save: remembered for this visit at least.
const memory = new Map<string, SetupStatus>();

/**
 * The last progress seen for a branch, per browser. The sidebar draws from
 * it, and stops asking the server once every step is done.
 */
export function savedStatus(locationId: string): SetupStatus | undefined {
	const held = memory.get(locationId);
	if (held) return held;
	try {
		const raw = localStorage.getItem(statusKey(locationId));
		const parsed = raw ? SetupStatus.safeParse(JSON.parse(raw)) : undefined;
		if (parsed?.success) {
			memory.set(locationId, parsed.data);
			return parsed.data;
		}
	} catch {
		// unreadable: asked for again
	}
	return undefined;
}

export function saveStatus(locationId: string, status: SetupStatus): void {
	const before = memory.get(locationId);
	memory.set(locationId, status);
	try {
		localStorage.setItem(statusKey(locationId), JSON.stringify(status));
	} catch {
		// private mode: kept in memory only
	}
	if (JSON.stringify(before) !== JSON.stringify(status)) changed();
}

const key = (locationId: string) => `bite.admin.guide.${locationId}`;

export function tickedSteps(locationId: string): Set<GuideStepKey> {
	try {
		const raw = localStorage.getItem(key(locationId));
		return new Set(raw ? (JSON.parse(raw) as GuideStepKey[]) : []);
	} catch {
		return new Set();
	}
}

export function setTicked(
	locationId: string,
	step: GuideStepKey,
	on: boolean,
): void {
	const s = tickedSteps(locationId);
	if (on) s.add(step);
	else s.delete(step);
	try {
		localStorage.setItem(key(locationId), JSON.stringify([...s]));
	} catch {
		// private mode: forgotten next visit
	}
	changed();
}

/** The step to suggest next: the first open must-do step, else any open one. */
export function nextStep(steps: readonly GuideStep[]): GuideStep | undefined {
	return (
		steps.find((s) => !s.done && !s.optional) ?? steps.find((s) => !s.done)
	);
}
