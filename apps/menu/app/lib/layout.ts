import type { MenuModifierGroup, MenuProduct } from "./contracts";

/**
 * Photo cards, two across, when most of a category has photos; otherwise the
 * plain list, which reads better without them. Decide on the whole category,
 * not on search results, so the layout doesn't flip while a guest types.
 */
export function photoCards(products: readonly MenuProduct[]): boolean {
	const withPhoto = products.filter((p) => p.imageUrl).length;
	return products.length > 1 && withPhoto * 2 > products.length;
}

const PILL_NAME_MAX = 16;

/** Pick-one groups with a few short names (Small / Regular / Large) fit as buttons. */
export function asPills(group: MenuModifierGroup): boolean {
	return (
		group.maxSelect === 1 &&
		group.options.length <= 6 &&
		group.options.every((o) =>
			[o.name.en, o.name.ar ?? ""].every((n) => n.length <= PILL_NAME_MAX),
		)
	);
}
