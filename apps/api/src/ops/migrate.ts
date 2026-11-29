/**
 * Production database setup. Idempotent: the deploy runs it before every
 * start of the API.
 *
 *   1. Creates the bite_app / bite_system group roles (bootstrap-roles.sql).
 *   2. Creates or updates the two logins the apps use, with the passwords
 *      from the environment: bite_api (in bite_app, RLS applies) and
 *      bite_worker (BYPASSRLS, in bite_system).
 *   3. Runs the migrations as the schema owner.
 *
 * Env: DATABASE_OWNER_URL (schema owner, e.g. postgres), BITE_API_DB_PASSWORD,
 * BITE_WORKER_DB_PASSWORD. No demo data, no credentials printed.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runMigrations } from "@bite/db/migrate";
import postgres from "postgres";

function required(name: string): string {
	const v = process.env[name];
	if (!v) throw new Error(`${name} is required`);
	return v;
}

const ownerUrl = required("DATABASE_OWNER_URL");
const logins = [
	{
		name: "bite_api",
		group: "bite_app",
		bypass: false,
		pw: required("BITE_API_DB_PASSWORD"),
	},
	{
		name: "bite_worker",
		group: "bite_system",
		bypass: true,
		pw: required("BITE_WORKER_DB_PASSWORD"),
	},
];
for (const l of logins) {
	if (Buffer.byteLength(l.pw) < 16) {
		throw new Error(`the ${l.name} password must be at least 16 characters`);
	}
}

const sql = postgres(ownerUrl, { max: 1, onnotice: () => {} });
try {
	await sql.unsafe(
		readFileSync(
			fileURLToPath(
				new URL(
					"../../../../packages/db/sql/bootstrap-roles.sql",
					import.meta.url,
				),
			),
			"utf8",
		),
	);
	for (const l of logins) {
		const [row] =
			await sql`select 1 as x from pg_roles where rolname = ${l.name}`;
		const attrs = `login ${l.bypass ? "bypassrls" : "nobypassrls"} password ${quoteLiteral(l.pw)}`;
		await sql.unsafe(
			row
				? `alter role ${l.name} ${attrs}`
				: `create role ${l.name} ${attrs} in role ${l.group}`,
		);
		await sql.unsafe(`grant ${l.group} to ${l.name}`);
	}
} finally {
	await sql.end();
}
await runMigrations(ownerUrl);
console.log(
	JSON.stringify({
		t: new Date().toISOString(),
		level: "info",
		msg: "database ready",
	}),
);

/** Postgres string literal. Passwords can't take bind parameters in DDL. */
function quoteLiteral(s: string): string {
	if (s.includes("\0")) throw new Error("password contains a NUL byte");
	return `'${s.replaceAll("'", "''")}'`;
}
