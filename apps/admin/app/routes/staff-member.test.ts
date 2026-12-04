import { afterEach, describe, expect, it, vi } from "vitest";
import { adminApi } from "../lib/api";
import type { Route } from "./+types/staff-member";
import { clientAction } from "./staff-member";

/** The Change PIN dialog posts `intent=resetPin` to an existing person's page. */
const changePin = (staffId: string, pin: string) => {
	const body = new FormData();
	body.append("intent", "resetPin");
	body.append("pin", pin);
	return clientAction({
		request: new Request(`http://admin.test/staff/${staffId}`, {
			method: "POST",
			body,
		}),
		params: { staffId },
	} as unknown as Route.ClientActionArgs);
};

const someone = async (hasPin?: boolean) => {
	const s = (await adminApi().staff()).find(
		(x) =>
			x.isActive &&
			x.orgRole !== "owner" &&
			(hasPin === undefined || x.hasPin === hasPin),
	);
	if (!s) throw new Error("demo data has no such staff member");
	return s;
};

describe("Change PIN on an existing person", () => {
	afterEach(() => vi.restoreAllMocks());

	it("saves a good PIN for that person and says so", async () => {
		const s = await someone();
		const reset = vi.spyOn(adminApi(), "resetPin");
		expect(await changePin(s.id, "5590")).toEqual({ pinReset: true });
		expect(reset).toHaveBeenCalledExactlyOnceWith(s.id, "5590");
	});

	it("creates the first PIN for someone who has none", async () => {
		const api = adminApi();
		const invited = await api.inviteStaff({
			email: "no-pin@test.bite",
			displayName: "No Pin Yet",
			orgRole: "admin",
			locations: [],
		});
		expect(invited.staff.hasPin).toBe(false);
		expect(await changePin(invited.staff.id, "7384")).toEqual({
			pinReset: true,
		});
		const after = (await api.staff()).find((x) => x.id === invited.staff.id);
		expect(after?.hasPin).toBe(true);
	});

	it("keeps an easy-to-guess or malformed PIN out without calling the server", async () => {
		const s = await someone();
		const reset = vi.spyOn(adminApi(), "resetPin");
		expect(await changePin(s.id, "0000")).toEqual({
			errors: { pin: { key: "pin_weak" } },
		});
		expect(await changePin(s.id, "1234")).toEqual({
			errors: { pin: { key: "pin_weak" } },
		});
		for (const bad of ["12", "123456789", "12a4", ""]) {
			expect(await changePin(s.id, bad)).toEqual({
				errors: { pin: { key: "invalid_pin" } },
			});
		}
		expect(reset).not.toHaveBeenCalled();
	});

	it("reports a refused save as an error the dialog can show", async () => {
		const res = await changePin("not-a-person", "5590");
		expect(res).toEqual({ errors: { form: { key: "save_failed" } } });
	});
});
