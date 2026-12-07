"use client";

import type { StickToBottomContext } from "use-stick-to-bottom";

export type SessionScrollContext = Pick<StickToBottomContext, "scrollRef" | "stopScroll">;

export function scrollSessionTarget(
	target: Range | HTMLElement,
	scope: HTMLElement,
	context: SessionScrollContext | null,
): void {
	const node = "startContainer" in target ? target.startContainer : target;
	const main = context?.scrollRef.current;
	if (main?.contains(node)) context!.stopScroll();
	for (let element = node.parentElement; element && scope.contains(element); element = element.parentElement) {
		const view = element.ownerDocument.defaultView;
		const style = typeof view?.getComputedStyle === "function" ? view.getComputedStyle(element) : null;
		if (
			element !== main &&
			(!style || !/(auto|scroll)/.test(style.overflowY) || element.scrollHeight <= element.clientHeight)
		)
			continue;
		const rect = target.getBoundingClientRect();
		const container = element.getBoundingClientRect();
		element.scrollTo({ top: element.scrollTop + rect.top - container.top - 16, behavior: "instant" });
	}
}
