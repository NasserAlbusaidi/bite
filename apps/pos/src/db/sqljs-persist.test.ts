import { describe, expect, it } from "vitest";
import { kvGet, kvSet } from "./kv.js";
import { migrate } from "./migrations.js";
import { openSqlJs, type SqlJsPersistence } from "./sqljs-driver.js";

function memoryStore() {
	let file: Uint8Array | null = null;
	let saves = 0;
	const store: SqlJsPersistence & { saves(): number; fail: boolean } = {
		fail: false,
		load: async () => file,
		save: async (b) => {
			if (store.fail) throw new Error("quota");
			file = b.slice();
			saves++;
		},
		saves: () => saves,
	};
	return store;
}

describe("sql.js persistence (browser till)", () => {
	it("a reopened database has what was written before the 'reload'", async () => {
		const store = memoryStore();
		const a = await openSqlJs({ persist: store });
		await migrate(a);
		await a.transaction((tx) => kvSet(tx, "device.token", "tok-1"));
		await kvSet(a, "lang", "ar");
		await a.close();

		const b = await openSqlJs({ persist: store });
		await migrate(b);
		expect(await kvGet(b, "device.token")).toBe("tok-1");
		expect(await kvGet(b, "lang")).toBe("ar");
		const [fk] = await b.all<{ foreign_keys: number }>("PRAGMA foreign_keys");
		expect(fk?.foreign_keys).toBe(1);
	});

	it("reads and rolled-back transactions don't save", async () => {
		const store = memoryStore();
		const db = await openSqlJs({ persist: store });
		await migrate(db);
		const n = store.saves();
		await db.all("SELECT * FROM kv");
		await db
			.transaction(async (tx) => {
				await kvSet(tx, "x", "1");
				throw new Error("nope");
			})
			.catch(() => {});
		expect(store.saves()).toBe(n);
	});

	it("a failed save never fails the write, and is retried on the next one", async () => {
		const store = memoryStore();
		const db = await openSqlJs({ persist: store });
		await migrate(db);
		store.fail = true;
		await expect(kvSet(db, "a", "1")).resolves.toBeUndefined();
		store.fail = false;
		await db.all("SELECT 1");
		await kvSet(db, "a", "1"); // same value: still saves, the last one failed
		const again = await openSqlJs({ persist: store });
		expect(await kvGet(again, "a")).toBe("1");
	});
});
