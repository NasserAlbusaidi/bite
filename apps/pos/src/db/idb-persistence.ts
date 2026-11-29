import type { SqlJsPersistence } from "./sqljs-driver.js";

const DB = "bite-pos";
const STORE = "files";

function open(): Promise<IDBDatabase> {
	return new Promise((resolve, reject) => {
		const req = indexedDB.open(DB, 1);
		req.onupgradeneeded = () => req.result.createObjectStore(STORE);
		req.onsuccess = () => resolve(req.result);
		req.onerror = () => reject(req.error);
	});
}

/**
 * Keeps the browser till's SQLite file in IndexedDB. A save resolves only
 * once the transaction is committed. Asks the browser not to evict it.
 */
export async function idbPersistence(
	key = "pos.sqlite",
): Promise<SqlJsPersistence> {
	const db = await open();
	void navigator.storage?.persist?.().catch(() => {});
	return {
		load: () =>
			new Promise((resolve, reject) => {
				const req = db.transaction(STORE).objectStore(STORE).get(key);
				req.onsuccess = () =>
					resolve(req.result instanceof Uint8Array ? req.result : null);
				req.onerror = () => reject(req.error);
			}),
		save: (bytes) =>
			new Promise((resolve, reject) => {
				const tx = db.transaction(STORE, "readwrite", {
					durability: "strict",
				});
				tx.objectStore(STORE).put(bytes, key);
				tx.oncomplete = () => resolve();
				tx.onerror = () => reject(tx.error);
				tx.onabort = () => reject(tx.error);
			}),
	};
}
