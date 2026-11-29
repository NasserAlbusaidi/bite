import { randomUUID } from "node:crypto";
import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../env.js";

const SAFE_ID = /^[A-Za-z0-9._-]{8,64}$/;

/**
 * Gives every request an id (a proxy's x-request-id if it looks sane, else a
 * new one), echoes it back, and logs one line when the response is ready:
 * route pattern (never the raw path: it can hold guest order tokens), status,
 * duration, and who called (org, device, staff) when known.
 * Health checks are not logged.
 */
export const requestLog: MiddlewareHandler<AppEnv> = async (c, next) => {
	const incoming = c.req.header("x-request-id");
	const id = incoming && SAFE_ID.test(incoming) ? incoming : randomUUID();
	c.set("requestId", id);
	const started = performance.now();
	await next();
	c.header("x-request-id", id);
	if (c.req.path === "/health") return;
	const log = c.get("deps").log;
	if (!log) return;
	const device = c.get("device");
	const staff = c.get("staff");
	const admin = c.get("admin");
	const status = c.res.status;
	log(status >= 500 ? "error" : status >= 400 ? "warn" : "info", "request", {
		reqId: id,
		method: c.req.method,
		route: c.req.routePath,
		status,
		ms: Math.trunc(performance.now() - started),
		...(device && { orgId: device.orgId, deviceId: device.deviceId }),
		...(staff && { memberId: staff.memberId }),
		...(admin && { orgId: admin.orgId, userId: admin.userId }),
	});
};
