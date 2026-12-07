import { useCallback, useRef, useState } from "react";
import { splitDraft } from "@/src/core";

// A closure keeps the state value from its own render, even after an await.
export function useDraft() {
	const [text, setText] = useState("");
	const textRef = useRef("");

	const applyText = useCallback((value: string) => {
		textRef.current = value;
		setText(value);
	}, []);

	return { text, textRef, applyText, parts: splitDraft(text) };
}
