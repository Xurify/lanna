export const POPOVER_EDGE = 12;
export const POPOVER_GAP = 14;

export function fitPopoverTop(selTop: number, selBottom: number, height: number, viewport: number): number {
	const above = selTop - POPOVER_GAP - height;
	const below = selBottom + POPOVER_GAP;
	if (above >= POPOVER_EDGE) return above;
	if (below + height <= viewport - POPOVER_EDGE) return below;
	const roomAbove = selTop - POPOVER_GAP - POPOVER_EDGE;
	const roomBelow = viewport - POPOVER_EDGE - below;
	const top = roomAbove > roomBelow ? above : below;
	return Math.max(POPOVER_EDGE, Math.min(top, viewport - POPOVER_EDGE - height));
}
