/**
 * Make a Bite operator: a back-office login with access to /platform, where
 * restaurants are created. Run once after the first deploy:
 *
 *   docker compose run --rm migrate tsx apps/api/src/ops/platform-admin.ts you@bite.om
 *
 * Creates the login if it doesn't exist (password from PLATFORM_ADMIN_PASSWORD,
 * at least 12 characters), otherwise just grants it. Env: DATABASE_URL
 * (bite_api login), DATABASE_OWNER_URL (schema owner), PUBLIC_API_URL.
 */
import { createDb, schema as s } from "@bite/db";
import { eq, sql } from "@bite/db/orm";
import { createAuth } from "../auth/better-auth.js";
import { newSecret } from "../lib/tokens.js";

function required(name: string): string {
	const v = process.env[name];
	if (!v) throw new Error(`${name} is required`);
	return v;
}

const email = process.argv[2]?.trim().toLowerCase();
if (!email?.includes("@")) {
	throw new Error("usage: platform-admin.ts <email>");
}

const owner = createDb(required("DATABASE_OWNER_URL"), { max: 1 });
try {
	const [u] = await owner.db
		.select({ id: s.authUsers.id })
		.from(s.authUsers)
		.where(eq(s.authUsers.email, email));
	let userId = u?.id;
	if (!userId) {
		const password = required("PLATFORM_ADMIN_PASSWORD");
		if (password.length < 12) {
			throw new Error("PLATFORM_ADMIN_PASSWORD must be at least 12 characters");
		}
		const api = createDb(required("DATABASE_URL"), { max: 1 });
		try {
			const auth = createAuth(api.db, {
				secret: newSecret(),
				baseURL: required("PUBLIC_API_URL"),
				trustedOrigins: [],
			});
			userId = (
				await auth.api.signUpEmail({
					body: { email, password, name: "Bite Ops" },
				})
			).user.id;
		} finally {
			await api.client.end();
		}
	}
	await owner.db.execute(sql`
		insert into platform_admins (user_id, note) values (${userId}, 'ops script')
		on conflict (user_id) do nothing`);
	console.log(`${email} can now open /platform in the back office`);
} finally {
	await owner.client.end();
}
