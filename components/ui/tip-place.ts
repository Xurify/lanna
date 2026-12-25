export type TipSide = "top" | "bottom" | "left" | "right";
export type TipAlign = "start" | "center";

type Box = Pick<DOMRect, "top" | "left" | "width" | "height">;
type Size = { width: number; height: number };

const GAP = 6;
const SCREEN_MARGIN = 12;

const OPPOSITE: Record<TipSide, TipSide> = { top: "bottom", bottom: "top", left: "right", right: "left" };

export function placeTip(anchor: Box, tip: Size, viewport: Size, side: TipSide, align: TipAlign) {
	const right = anchor.left + anchor.width;
	const bottom = anchor.top + anchor.height;
	const room: Record<TipSide, number> = {
		top: anchor.top,
		bottom: viewport.height - bottom,
		left: anchor.left,
		right: viewport.width - right,
	};
	const upright = side === "top" || side === "bottom";
	const needed = GAP + SCREEN_MARGIN + (upright ? tip.height : tip.width);
	const chosen = room[side] < needed ? OPPOSITE[side] : side;

	const along = (start: number, length: number, own: number) =>
		align === "start" ? start : start + (length - own) / 2;
	const across = {
		top: anchor.top - GAP - tip.height,
		bottom: bottom + GAP,
		left: anchor.left - GAP - tip.width,
		right: right + GAP,
	}[chosen];
	const inside = (position: number, own: number, whole: number) =>
		Math.max(SCREEN_MARGIN, Math.min(position, whole - SCREEN_MARGIN - own));

	const top = upright ? across : along(anchor.top, anchor.height, tip.height);
	const left = upright ? along(anchor.left, anchor.width, tip.width) : across;
	return { top: inside(top, tip.height, viewport.height), left: inside(left, tip.width, viewport.width) };
}
