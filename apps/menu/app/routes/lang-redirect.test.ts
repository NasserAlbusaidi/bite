import { describe, expect, it } from "vitest";
import routes from "../routes";
import { loader } from "./lang-redirect";

type Args = Parameters<typeof loader>[0];
const call = (url: string, params: Record<string, string>, lang = "en") =>
	loader({
		request: new Request(url, { headers: { "accept-language": lang } }),
		params,
	} as unknown as Args) as Response;

describe("lang redirect", () => {
	it("sends a legacy /menu/{slug} QR sticker to the new menu, keeping the table", () => {
		const r = call("https://bite.om/menu/sourdough?table=4", {
			slug: "sourdough",
		});
		expect(r.status).toBe(302);
		expect(r.headers.get("location")).toBe("/en/sourdough?table=4");
	});

	it("picks Arabic from the phone's language", () => {
		const r = call(
			"https://bite.om/menu/sourdough",
			{ slug: "sourdough" },
			"ar",
		);
		expect(r.headers.get("location")).toBe("/ar/sourdough");
	});

	it("never redirects off-site", () => {
		const r = call("https://bite.om/menu/x", { slug: "//evil.com" });
		expect(r.headers.get("location")).toBe("/en/%2F%2Fevil.com");
	});

	it("routes /menu/:slug to the redirect", () => {
		const legacy = routes.find((r) => r.path === "menu/:slug");
		expect(legacy?.file).toBe("routes/lang-redirect.tsx");
	});
});
