import initSqlJs, { type Database, type SqlJsStatic } from "sql.js";
import {
	Mutex,
	type Row,
	type SqlDriver,
	type SqlExecutor,
	type SqlValue,
} from "./driver.js";

let sqlPromise: Promise<SqlJsStatic> | undefined;

/**
 * Where a browser till keeps its database between reloads. `save` gets the
 * whole file after every change and must not resolve before it is stored.
 */
export interface SqlJsPersistence {
	load(): Promise<Uint8Array | null>;
	save(bytes: Uint8Array): Promise<void>;
}

/**
 * sql.js driver: SQLite in WASM. Used by the till in a browser and by unit
 * tests in Node. With `persist` (IndexedDB in a browser) every change is
 * saved before the write resolves, so a reload keeps unsent sales, the
 * pairing and the offline PIN check. Without it, memory only (tests).
 * The tablet app uses the Capacitor driver instead.
 */
export async function openSqlJs(opts?: {
	locateFile?: (file: string) => string;
	persist?: SqlJsPersistence;
}): Promise<SqlDriver> {
	sqlPromise ??= initSqlJs(
		opts?.locateFile ? { locateFile: opts.locateFile } : undefined,
	);
	const SQL = await sqlPromise;
	const saved = opts?.persist ? await opts.persist.load() : null;
	return new SqlJsDriver(
		saved ? new SQL.Database(saved) : new SQL.Database(),
		opts?.persist,
	);
}

class SqlJsDriver implements SqlDriver {
	private readonly mutex = new Mutex();
	private inTx = false;

	constructor(
		private readonly db: Database,
		private readonly persist?: SqlJsPersistence,
	) {
		db.run("PRAGMA foreign_keys = ON");
	}

	private changes(): number {
		const r = this.db.exec("SELECT total_changes()");
		return Number(r[0]?.values[0]?.[0] ?? 0);
	}

	/** A save failed; the next write saves even if it changes nothing. */
	private unsaved = false;

	/**
	 * Save the file if anything changed since `before`. Runs under the mutex.
	 * A failed save never fails the write (it is committed in memory and the
	 * outbox still sends it); it is retried on the next write.
	 */
	private async flush(before: number) {
		if (!this.persist) return;
		if (!this.unsaved && this.changes() === before) return;
		const bytes = this.db.export();
		// export() can reset connection pragmas.
		this.db.run("PRAGMA foreign_keys = ON");
		try {
			await this.persist.save(bytes);
			this.unsaved = false;
		} catch (err) {
			this.unsaved = true;
			console.error("local database not saved", err);
		}
	}

	private readonly exec: SqlExecutor = {
		run: async (sql, params = []) => {
			this.db.run(sql, params as SqlValue[]);
		},
		all: async <T extends Row>(
			sql: string,
			params: readonly SqlValue[] = [],
		) => {
			const stmt = this.db.prepare(sql);
			try {
				stmt.bind(params as SqlValue[]);
				const rows: T[] = [];
				while (stmt.step()) rows.push(stmt.getAsObject() as T);
				return rows;
			} finally {
				stmt.free();
			}
		},
	};

	run(sql: string, params?: readonly SqlValue[]) {
		return this.mutex.lock(async () => {
			const before = this.persist ? this.changes() : 0;
			await this.exec.run(sql, params);
			await this.flush(before);
		});
	}

	all<T extends Row = Row>(sql: string, params?: readonly SqlValue[]) {
		return this.mutex.lock(() => this.exec.all<T>(sql, params));
	}

	async execScript(sql: string) {
		await this.mutex.lock(async () => {
			const before = this.persist ? this.changes() : 0;
			this.db.exec(sql);
			// DDL doesn't count as a change: always save after a script.
			await this.flush(before - 1);
		});
	}

	transaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
		return this.mutex.lock(async () => {
			if (this.inTx) throw new Error("Nested transactions are not supported");
			this.inTx = true;
			const before = this.persist ? this.changes() : 0;
			this.db.run("BEGIN IMMEDIATE");
			let out: T;
			try {
				out = await fn(this.exec);
				this.db.run("COMMIT");
			} catch (err) {
				this.db.run("ROLLBACK");
				throw err;
			} finally {
				this.inTx = false;
			}
			await this.flush(before);
			return out;
		});
	}

	async close() {
		this.db.close();
	}
}
