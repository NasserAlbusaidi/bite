import type { T } from "../lib/i18n";

/**
 * The PIN in big digits with what to tell the person. The one hand-over look,
 * shared by "Add a person" and "Change PIN", so there are never two PIN slips.
 */
export function PinHandover({ pin, t }: { pin: string; t: T }) {
	return (
		<div className="ap-ready__block">
			<p>{t("ap_ready_pin")}</p>
			<p className="ap-ready__pin" dir="ltr">
				{pin.split("").map((d, i) => (
					// biome-ignore lint/suspicious/noArrayIndexKey: digits repeat; position is the identity
					<span key={i}>{d}</span>
				))}
			</p>
			<p className="muted small">{t("ap_ready_pin_note")}</p>
		</div>
	);
}
