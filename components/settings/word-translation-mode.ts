"use client";

import { useEffect, useState } from "react";

export type WordTranslationMode = "dictionary" | "hybrid" | "google";

const WORD_TRANSLATION_MODE_KEY = "lanna:word-translation-mode";
const WORD_TRANSLATION_MODE_EVENT = "lanna:word-translation-mode-change";

function getWordTranslationMode(): WordTranslationMode {
	if (typeof window === "undefined") return "hybrid";
	try {
		const raw = localStorage.getItem(WORD_TRANSLATION_MODE_KEY);
		if (raw === "dictionary" || raw === "hybrid" || raw === "google") {
			return raw;
		}
	} catch {
		// Storage unavailable in restricted browsing contexts.
	}
	return "hybrid";
}

function setWordTranslationMode(mode: WordTranslationMode): void {
	if (typeof window === "undefined") return;
	try {
		localStorage.setItem(WORD_TRANSLATION_MODE_KEY, mode);
		window.dispatchEvent(new CustomEvent(WORD_TRANSLATION_MODE_EVENT, { detail: mode }));
	} catch {
		// Storage unavailable in restricted browsing contexts.
	}
}

export function useWordTranslationMode(): [WordTranslationMode, (next: WordTranslationMode) => void] {
	const [mode, setMode] = useState<WordTranslationMode>("hybrid");

	useEffect(() => {
		setMode(getWordTranslationMode());
		const onUpdate = () => setMode(getWordTranslationMode());
		window.addEventListener(WORD_TRANSLATION_MODE_EVENT, onUpdate);
		window.addEventListener("storage", onUpdate);
		return () => {
			window.removeEventListener(WORD_TRANSLATION_MODE_EVENT, onUpdate);
			window.removeEventListener("storage", onUpdate);
		};
	}, []);

	const update = (next: WordTranslationMode) => {
		setMode(next);
		setWordTranslationMode(next);
	};

	return [mode, update];
}
