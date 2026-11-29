import { Hono } from "hono";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import type { AppEnv } from "../env.js";
import { onError } from "../lib/errors.js";
import { jsonLogger, type LogFields } from "../lib/log.js";
import { requestLog } from "../middleware/request-log.js";
import { type Harness, ownerUrl, setupHarness } from "./harness.js";

type Line = { level: string; msg: string } & LogFields;

function capture() {
	const lines: Line[] = [];
	const push = (l: string) => lines.push(JSON.parse(l) as Line);
	return { lines, log: jsonLogger(push, push) };
}

describe("request log (no database)", () => {
	it("logs a 500 with the stack and request id, and answers a bare internal error", async () => {
		const { lines, log } = capture();
		const app = new Hono<AppEnv>()
			.use(async (c, next) => {
				c.set("deps", { log } as AppEnv["Variables"]["deps"]);
				await next();
			})
			.use(requestLog)
			.get("/boom/:id", () => {
				throw new Error("kaput");
			});
		app.onError(onError);
		const res = await app.request("/boom/secret-token", {
			headers: { "x-request-id": "proxy-req-123" },
		});
		expect(res.status).toBe(500);
		expect(await res.json()).toEqual({
			error: { code: "internal", message: "internal error" },
		});
		expect(res.headers.get("x-request-id")).toBe("proxy-req-123");
		const err = lines.find((l) => l.msg === "unhandled");
		expect(err).toMatchObject({
			level: "error",
			reqId: "proxy-req-123",
			route: "/boom/:id",
			err: { message: "kaput" },
		});
		const req = lines.find((l) => l.msg === "request");
		expect(req).toMatchObject({
			level: "error",
			status: 500,
			route: "/boom/:id",
		});
		expect(JSON.stringify(lines)).not.toContain("secret-token");
	});

	it("replaces a junk request id", async () => {
		const { log } = capture();
		const app = new Hono<AppEnv>()
			.use(async (c, next) => {
				c.set("deps", { log } as AppEnv["Variables"]["deps"]);
				await next();
			})
			.use(requestLog)
			.get("/", (c) => c.text("ok"));
		const res = await app.request("/", {
			headers: { "x-request-id": "bad id with spaces" },
		});
		expect(res.headers.get("x-request-id")).toMatch(/^[0-9a-f-]{36}$/);
	});
});

describe.runIf(ownerUrl)("request log + health", () => {
	let h: Harness;
	beforeAll(async () => {
		h = await setupHarness();
	});
	afterAll(() => h?.close());

	it("logs the route pattern, never the slug or token in the path", async () => {
		const { lines, log } = capture();
		const app = createApp({ ...h.deps, log });
		const res = await app.request("/v1/public/locations/no-such-place/menu");
		expect(res.status).toBe(404);
		expect(lines).toHaveLength(1);
		expect(lines[0]).toMatchObject({
			msg: "request",
			level: "warn",
			method: "GET",
			route: "/v1/public/locations/:slug/menu",
			status: 404,
		});
		expect(JSON.stringify(lines)).not.toContain("no-such-place");
	});

	it("health checks the database and is not logged", async () => {
		const { lines, log } = capture();
		const app = createApp({ ...h.deps, log });
		const res = await app.request("/health");
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ ok: true });
		expect(lines).toHaveLength(0);
	});
});
