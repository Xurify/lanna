"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";

const SelectionWordBankBar = dynamic(
	() => import("@/components/words/selection-word-bank").then((module) => module.SelectionWordBankBar),
	{ ssr: false },
);

const LEARNING_CONTAINER_SELECTOR =
	'[data-word-lookup-enabled="true"], [data-selectable-words="true"], [data-word-column], .lanna-source-passage';

export function SelectionWordBankTrigger() {
	const [armed, setArmed] = useState(false);

	useEffect(() => {
		if (armed) return;
		const armIfSelected = () => {
			const selection = window.getSelection();
			if (!selection || selection.isCollapsed || !selection.toString().trim()) return;
			const anchorNode = selection.anchorNode;
			const element = anchorNode instanceof Element ? anchorNode : anchorNode?.parentElement;
			if (element?.closest(LEARNING_CONTAINER_SELECTOR)) {
				setArmed(true);
			}
		};
		document.addEventListener("selectionchange", armIfSelected);
		document.addEventListener("mouseup", armIfSelected);
		return () => {
			document.removeEventListener("selectionchange", armIfSelected);
			document.removeEventListener("mouseup", armIfSelected);
		};
	}, [armed]);

	return armed ? <SelectionWordBankBar /> : null;
}
