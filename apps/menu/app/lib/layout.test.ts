import { describe, expect, it } from "vitest";
import type { MenuModifierGroup, MenuProduct } from "./contracts";
import { asPills, photoCards } from "./layout";

const items = (...photos: (string | null)[]) =>
	photos.map((imageUrl) => ({ imageUrl }) as MenuProduct);

describe("photoCards", () => {
	it("needs photos on more than half the category", () => {
		expect(photoCards(items("a", "b", null))).toBe(true);
		expect(photoCards(items("a", null))).toBe(false);
		expect(photoCards(items(null, null))).toBe(false);
	});
	it("keeps a lone item as a full-width row", () => {
		expect(photoCards(items("a"))).toBe(false);
		expect(photoCards([])).toBe(false);
	});
});

describe("asPills", () => {
	const group = (maxSelect: number, ...names: string[]) =>
		({
			maxSelect,
			options: names.map((en) => ({ name: { en } })),
		}) as unknown as MenuModifierGroup;

	it("is for pick-one groups with a few short names", () => {
		expect(asPills(group(1, "Small", "Regular", "Large"))).toBe(true);
		expect(asPills(group(2, "Small", "Regular"))).toBe(false);
		expect(asPills(group(1, "Lactose-free whole milk"))).toBe(false);
		expect(asPills(group(1, ..."abcdefg"))).toBe(false);
	});
	it("checks the Arabic name too", () => {
		const g = group(1, "Oat");
		if (g.options[0]) g.options[0].name.ar = "حليب الشوفان العضوي الطازج";
		expect(asPills(g)).toBe(false);
	});
});
