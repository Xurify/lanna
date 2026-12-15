import type React from "react";

// Chromium builds its context menu from the selection after the page's contextmenu handler has run.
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
