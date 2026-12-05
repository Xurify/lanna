import type React from "react";

/**
 * A `contextmenu` handler that selects the element's text, so a title drawn as
 * a button or a link can be copied. Chromium reads the selection for its menu
 * after the page's handler runs, so the browser's own menu and the desktop
 * app's (`electron/context-menu.cjs`) both offer Copy. A part of the text the
 * learner already selected is kept.
 */
export function selectOnRightClick(e: React.MouseEvent<HTMLElement>): void {
	const selection = window.getSelection();
	if (!selection) return;
	const el = e.currentTarget;
	if (!selection.isCollapsed && el.contains(selection.anchorNode) && el.contains(selection.focusNode)) return;
	const range = document.createRange();
	range.selectNodeContents(el);
	selection.removeAllRanges();
	selection.addRange(range);
}
