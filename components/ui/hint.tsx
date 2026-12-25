"use client";

import * as React from "react";
import { Tooltip, TooltipProvider, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip";
import { keysFor, showKeys, type KeyAction } from "@/src/core";

interface HintProps {
	label: string;
	action?: KeyAction;
	binding?: string;
	side?: "top" | "bottom" | "left" | "right";
	children: React.ReactElement;
}

function hintText(label: string, action?: KeyAction, binding?: string): string {
	const live = action ? showKeys(keysFor(action)) : binding ? showKeys(binding) : "";
	return live ? `${label} (${live})` : label;
}

export function Hint({ label, action, binding, side = "top", children }: HintProps) {
	return (
		<TooltipProvider>
			<Tooltip>
				<TooltipTrigger asChild>{children}</TooltipTrigger>
				<TooltipContent side={side}>{hintText(label, action, binding)}</TooltipContent>
			</Tooltip>
		</TooltipProvider>
	);
}
