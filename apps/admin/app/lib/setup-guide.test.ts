import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
	AdminDevice,
	AdminLocationSettings,
	AdminMenu,
	AdminStaff,
} from "./contracts";
import { demoState, fixtureAdminApi } from "./fixtures";
import {
	type GuideStep,
	guideFinished,
	guideSteps,
	needsCheck,
	nextStep,
	savedStatus,
	saveStatus,
	setTicked,
	setupFacts,
	setupGuide,
	tickedSteps,
} from "./setup-guide";

const loc = {
	id: "b1",
	taxBps: 500,
	vatNumber: null,
	address: null,
	phone: null,
	businessHours: null,
} as unknown as AdminLocationSettings;
const empty: AdminMenu = { categories: [], products: [], modifierGroups: [] };

describe("setupGuide", () => {
	it("a brand-new branch has every step open", () => {
		const steps = setupGuide({
			location: loc,
			menu: empty,
			staff: [],
			devices: [],
			ticked: new Set(),
		});
		expect(steps.filter((s) => s.done)).toEqual([]);
		expect(steps.find((s) => s.key === "till")?.to).toBe("/devices");
	});
	it("counts only this branch's floor staff and live devices", () => {
		const staff = [
			{
				isActive: true,
				hasPin: true,
				orgRole: "staff",
				locations: [{ locationId: "b2", role: "cashier" }],
			},
			{ isActive: true, hasPin: true, orgRole: "owner", locations: [] },
		] as unknown as AdminStaff[];
		const devices = [
			{
				kind: "pos",
				revokedAt: "2026-01-01T00:00:00Z",
				lastSeenAt: "2026-01-01T00:00:00Z",
			},
			{ kind: "kds", revokedAt: null, lastSeenAt: "2026-01-02T00:00:00Z" },
			// Added but nobody typed its code in: not done yet.
			{ kind: "pos", revokedAt: null, lastSeenAt: null },
		] as AdminDevice[];
		const steps = setupGuide({
			location: loc,
			menu: empty,
			staff,
			devices,
			ticked: new Set(),
		});
		const done = (k: string) => steps.find((s) => s.key === k)?.done;
		expect(done("team")).toBe(false);
		expect(done("till")).toBe(false);
		expect(done("kitchen")).toBe(true);
	});
	it("no VAT means no VAT number needed; QR is ticked by hand", () => {
		const steps = setupGuide({
			location: { ...loc, taxBps: 0 } as AdminLocationSettings,
			menu: empty,
			staff: [],
			devices: [],
			ticked: new Set(["qr"]),
		});
		expect(steps.find((s) => s.key === "vat")?.done).toBe(true);
		expect(steps.find((s) => s.key === "qr")?.done).toBe(true);
	});
});

describe("nextStep", () => {
	const step = (key: GuideStep["key"], done: boolean, optional = false) =>
		({ key, done, optional, to: "/" }) as GuideStep;
	it("suggests the first open must-do step before optional ones", () => {
		expect(
			nextStep([
				step("qr", false, true),
				step("menu", true),
				step("till", false),
			])?.key,
		).toBe("till");
	});
	it("falls back to an optional step, then to nothing", () => {
		expect(nextStep([step("menu", true), step("qr", false, true)])?.key).toBe(
			"qr",
		);
		expect(nextStep([step("menu", true)])).toBeUndefined();
	});
});

describe("setup progress for the sidebar", () => {
	const allDone = {
		details: true,
		hours: true,
		vat: true,
		menu: true,
		team: true,
		till: true,
		kitchen: true,
	};
	let n = 0;
	let branch = "";
	beforeEach(() => {
		const store = new Map<string, string>();
		vi.stubGlobal("localStorage", {
			getItem: (k: string) => store.get(k) ?? null,
			setItem: (k: string, v: string) => void store.set(k, v),
			removeItem: (k: string) => void store.delete(k),
		});
		// A fresh branch per test: saved progress is also held in memory.
		branch = `branch-${++n}`;
	});

	it("the yes/no status gives the same steps as the full data", () => {
		const input = {
			location: {
				...loc,
				address: "Muscat",
				phone: "+968",
			} as AdminLocationSettings,
			menu: empty,
			staff: [] as AdminStaff[],
			devices: [] as AdminDevice[],
		};
		const ticked = new Set<GuideStep["key"]>(["qr"]);
		expect(guideSteps(loc.id, setupFacts(input), ticked)).toEqual(
			setupGuide({ ...input, ticked }),
		);
	});

	it("asks the server until every step has been seen done, then never again", () => {
		expect(savedStatus(branch)).toBeUndefined();
		expect(needsCheck(branch)).toBe(true);
		saveStatus(branch, { ...allDone, till: false });
		expect(needsCheck(branch)).toBe(true);
		saveStatus(branch, allDone);
		// The QR card is still unticked: one step open.
		expect(needsCheck(branch)).toBe(true);
		setTicked(branch, "qr", true);
		expect(needsCheck(branch)).toBe(false);
		expect(
			guideFinished(guideSteps(branch, allDone, tickedSteps(branch))),
		).toBe(true);
	});

	it("is kept per branch, and the setup page can reopen a finished one", () => {
		saveStatus(branch, allDone);
		setTicked(branch, "qr", true);
		expect(needsCheck(branch)).toBe(false);
		expect(needsCheck(`${branch}-other`)).toBe(true);
		// e.g. the last product was archived: the setup page saves what it loaded.
		saveStatus(branch, { ...allDone, menu: false });
		expect(needsCheck(branch)).toBe(true);
	});

	it("survives a browser that can't save (private mode) for the visit", () => {
		vi.stubGlobal("localStorage", {
			getItem: () => {
				throw new Error("blocked");
			},
			setItem: () => {
				throw new Error("blocked");
			},
		});
		saveStatus(branch, { ...allDone, hours: false });
		expect(savedStatus(branch)?.hours).toBe(false);
	});

	it("ignores a saved value that isn't a status", () => {
		localStorage.setItem(`bite.admin.guide-status.${branch}`, '{"menu":"yes"}');
		expect(savedStatus(branch)).toBeUndefined();
		expect(needsCheck(branch)).toBe(true);
	});

	it("demo data answers the same status the setup page works out", async () => {
		const api = fixtureAdminApi(demoState(), null);
		const [location] = await api.locations();
		if (!location) throw new Error("demo has a branch");
		const [menu, staff, devices, status] = await Promise.all([
			api.menu(),
			api.staff(),
			api.devices(location.id),
			api.setupStatus(location.id),
		]);
		expect(status).toEqual(setupFacts({ location, menu, staff, devices }));
		await expect(api.setupStatus("nope")).rejects.toMatchObject({
			status: 404,
		});
	});
});
