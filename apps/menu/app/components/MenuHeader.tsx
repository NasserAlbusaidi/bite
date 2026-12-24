import { tenantAccent } from "@bite/ui";
import type { CSSProperties, ReactNode } from "react";
import { Link } from "react-router";
import type { GuestLocation } from "../lib/contracts";
import type { Lang, T } from "../lib/i18n";

const otherLang = (l: Lang): Lang => (l === "en" ? "ar" : "en");

/**
 * Bite's shell around the shop: a forest band with the shop's logo and name,
 * open/closed state and the language switch. The shop's brand colour drives
 * the buttons (see root.tsx); the band stays Bite. With a cover photo, the
 * photo sits behind the name and fades into the band.
 */
export function MenuHeader({
	location,
	lang,
	t,
	pricesIncludeTax,
	switchTo,
	table = null,
	children,
}: {
	location: GuestLocation;
	lang: Lang;
	t: T;
	pricesIncludeTax: boolean;
	/** Path (without the language prefix) for the language switch. */
	switchTo: string;
	/** The guest's table, from the table QR. */
	table?: string | null;
	children?: ReactNode;
}) {
	const { accent, coverUrl: cover } = location.theme;
	// Over a photo the band is always the dark forest one with white text: the
	// dark theme's light band would wash the photo out. Setting a theme here
	// resets the shop's colour, so put it back.
	const overPhoto = cover
		? {
				"data-theme": "light",
				...(accent
					? { style: tenantAccent(accent).vars as CSSProperties }
					: {}),
			}
		: {};
	return (
		<header className={`hero${cover ? " hero--cover" : ""}`} {...overPhoto}>
			{cover && (
				<img
					className="hero__cover"
					src={cover}
					alt=""
					width={1200}
					height={675}
					fetchPriority="high"
					decoding="async"
				/>
			)}
			<div className="hero__row">
				{location.theme.logoUrl && (
					<img
						className="hero__logo"
						src={location.theme.logoUrl}
						alt=""
						width={44}
						height={44}
					/>
				)}
				{!cover && (
					<span className="hero__kicker">{t("order_from_table")}</span>
				)}
				<Link
					className="chip chip--link"
					to={`/${otherLang(lang)}${switchTo}`}
					lang={otherLang(lang)}
					reloadDocument
				>
					{lang === "en" ? "عربي" : "EN"}
				</Link>
			</div>
			<h1 className="hero__title">{location.name}</h1>
			<div className="hero__meta">
				<span
					className={`chip status ${location.isAcceptingOrders ? "status--open" : "status--closed"}`}
				>
					{location.isAcceptingOrders ? t("status_open") : t("status_closed")}
				</span>
				{table && (
					<span className="chip chip--table">
						<bdi>{t("table_chip", { table })}</bdi>
					</span>
				)}
				{pricesIncludeTax && <span className="chip">{t("tax_included")}</span>}
			</div>
			{children}
		</header>
	);
}
