import { z } from "zod";
import {
	Bps,
	Id,
	Instant,
	LocalizedText,
	Minor,
	NonNegMinor,
} from "./common.js";

/** What @bite/core pricing needs from the location. Snapshotted on orders. */
export const LocationPricing = z.object({
	locationId: Id,
	currencyCode: z.string().length(3),
	currencyDecimals: z.int().min(0).max(4),
	pricesIncludeTax: z.boolean(),
	taxBps: Bps,
	timezone: z.string(),
	dayCutoffMinutes: z.int().min(0).max(1439),
});
export type LocationPricing = z.infer<typeof LocationPricing>;

export const MenuCategory = z.object({
	id: Id,
	parentId: Id.nullable(),
	name: LocalizedText,
	sortOrder: z.int(),
});

export const MenuModifierOption = z.object({
	id: Id,
	name: LocalizedText,
	priceDelta: Minor,
	sortOrder: z.int(),
	isAvailable: z.boolean(),
});

export const MenuModifierGroup = z.object({
	id: Id,
	name: LocalizedText,
	minSelect: z.int().min(0),
	maxSelect: z.int().min(1),
	options: z.array(MenuModifierOption),
});

/**
 * Dietary tags a product can carry. Guests filter the menu by them.
 * Order here is the display order.
 */
export const DIETARY_TAGS = [
	"vegetarian",
	"vegan",
	"gluten_free",
	"dairy_free",
	"nut_free",
	"spicy",
] as const;
export const DietaryTag = z.enum(DIETARY_TAGS);
export type DietaryTag = z.infer<typeof DietaryTag>;
/** Unique, known tags. Unknown tags from a newer server are dropped, not fatal. */
export const DietaryTags = z
	.array(z.string())
	.transform((tags) => DIETARY_TAGS.filter((t) => tags.includes(t)));

export const MenuProduct = z.object({
	id: Id,
	categoryId: Id,
	name: LocalizedText,
	description: LocalizedText.nullable(),
	/** Effective price at this location (override applied). Gross or net per LocationPricing. */
	price: NonNegMinor,
	/** Null = use LocationPricing.taxBps. */
	taxBps: Bps.nullable(),
	imageUrl: z.string().nullable(),
	/** Absent from older servers. */
	dietaryTags: DietaryTags.optional(),
	/** False = 86'd at this location. */
	isAvailable: z.boolean(),
	sortOrder: z.int(),
	modifierGroupIds: z.array(Id),
});

export const MenuPromotion = z.object({
	id: Id,
	name: z.string(),
	kind: z.enum(["percent", "fixed"]),
	/** Bps when percent, minor units off the unit price when fixed. */
	value: z.int().min(1),
	productId: Id.nullable(),
	categoryId: Id.nullable(),
	startsAt: Instant.nullable(),
	endsAt: Instant.nullable(),
	/** Local "HH:MM:SS"; may wrap midnight. */
	dailyStart: z.string().nullable(),
	dailyEnd: z.string().nullable(),
	/** 0 = Sunday. Null = every day. */
	daysOfWeek: z.array(z.int().min(0).max(6)).nullable(),
	priority: z.int(),
});

/**
 * Everything a tablet needs to price offline, or the guest menu needs to render.
 * Archived and hidden products are excluded; 86'd products are included with
 * isAvailable=false so the POS can grey them out.
 */
/**
 * What a receipt must say about the seller. With a VAT number the receipt
 * is a simplified tax invoice (Oman VAT: seller name, address, VATIN).
 */
export const ReceiptHeader = z.object({
	businessName: z.string(),
	branchName: z.string(),
	address: z.string().nullable(),
	phone: z.string().nullable(),
	vatNumber: z.string().nullable(),
});
export type ReceiptHeader = z.infer<typeof ReceiptHeader>;

export const MenuSnapshot = z.object({
	location: LocationPricing,
	/** Absent from servers older than receipt headers. */
	receipt: ReceiptHeader.optional(),
	/** Changes whenever anything in the snapshot changes. Use as ETag. */
	menuVersion: z.string(),
	generatedAt: Instant,
	categories: z.array(MenuCategory),
	products: z.array(MenuProduct),
	modifierGroups: z.array(MenuModifierGroup),
	promotions: z.array(MenuPromotion),
});
export type MenuSnapshot = z.infer<typeof MenuSnapshot>;

/** 86 / un-86 a product at the caller's location. */
export const SetAvailabilityRequest = z.object({ isAvailable: z.boolean() });

export type MenuCategory = z.infer<typeof MenuCategory>;
export type MenuModifierOption = z.infer<typeof MenuModifierOption>;
export type MenuModifierGroup = z.infer<typeof MenuModifierGroup>;
export type MenuProduct = z.infer<typeof MenuProduct>;
export type MenuPromotion = z.infer<typeof MenuPromotion>;
export type SetAvailabilityRequest = z.infer<typeof SetAvailabilityRequest>;
