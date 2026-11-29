import { Capacitor } from "@capacitor/core";
import wasmUrl from "sql.js/dist/sql-wasm.wasm?url";
import type { SqlDriver } from "./db/driver.js";
import { migrate } from "./db/migrations.js";

/**
 * Opens the local database: native SQLite in the tablet app, sql.js saved
 * to IndexedDB in a browser (so a reload keeps unsent sales and the pairing).
 */
export async function openLocalDb(): Promise<SqlDriver> {
	let db: SqlDriver;
	if (Capacitor.isNativePlatform()) {
		const { openCapacitorSqlite } = await import("./db/capacitor-driver.js");
		db = await openCapacitorSqlite();
	} else {
		const { openSqlJs } = await import("./db/sqljs-driver.js");
		const { idbPersistence } = await import("./db/idb-persistence.js");
		const persist =
			typeof indexedDB === "undefined"
				? undefined
				: await idbPersistence().catch((err) => {
						console.error(
							"IndexedDB unavailable; till data won't survive a reload",
							err,
						);
						return undefined;
					});
		db = await openSqlJs({
			locateFile: () => wasmUrl,
			...(persist && { persist }),
		});
	}
	await migrate(db);
	return db;
}
