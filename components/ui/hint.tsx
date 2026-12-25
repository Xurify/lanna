import type { ReactElement } from "react";
import { Tip } from "@/components/ui/tip";
import type { TipSide } from "@/components/ui/tip-place";
import { keysFor, showKeys, type KeyAction } from "@/src/core";

interface HintProps {
	label: string;
	action?: KeyAction;
	binding?: string;
	side?: TipSide;
	children: ReactElement<{ "aria-describedby"?: string }>;
}

export function Hint({ label, action, binding = "", side, children }: HintProps) {
	const keys = showKeys(action ? keysFor(action) : binding);
	return (
		<Tip side={side} tip={keys ? `${label} (${keys})` : label}>
			{children}
		</Tip>
	);
}
