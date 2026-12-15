"use client";

import { useEffect } from "react";
import { createPortal } from "react-dom";
import { useBackdropDismiss } from "@/components/backdrop-dismiss";
import { Button } from "@/components/ui/button";
import { belongsToLayoutAccent } from "@/src/core";

export type AbortMode = "turn" | "question" | "problem";

const COPY: Record<AbortMode, { title: string; line: string; action: string }> = {
	turn: {
		title: "Stop the tutor's answer?",
		line: "What it has written so far stays in the chat.",
		action: "Stop",
	},
	question: {
		title: "Skip this question?",
		line: "The tutor moves on without your answer.",
		action: "Skip",
	},
	problem: {
		title: "Skip this problem?",
		line: "It is dropped, and the answer is not shown.",
		action: "Skip",
	},
};

function AbortTurnBody({
	mode,
	onClose,
	onConfirm,
	busy = false,
}: {
	mode: AbortMode;
	onClose: () => void;
	onConfirm: () => void;
	busy?: boolean;
}) {
	const backdropDismiss = useBackdropDismiss(onClose);
	const copy = COPY[mode];
	return (
		<div
			role="dialog"
			aria-modal="true"
			aria-label={copy.title}
			data-testid="abort-turn-dialog"
			className="lanna-fade fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
			{...backdropDismiss}
		>
			<div
				className="lanna-dialog-in w-[28rem] max-w-[calc(100vw-2rem)] rounded-xl bg-card p-6 shadow-raise-hi"
				onClick={(e) => e.stopPropagation()}
			>
				<h2 className="text-base font-semibold text-foreground" data-testid="abort-turn-title">
					{copy.title}
				</h2>
				<p className="mt-3 text-sm leading-relaxed text-muted-foreground" data-testid="abort-turn-line">
					{copy.line}
					{busy && mode !== "turn" ? " The tutor's current answer stops too." : ""}
				</p>
				<div className="mt-6 flex flex-wrap justify-end gap-3">
					<Button type="button" variant="outline" size="sm" data-testid="abort-turn-cancel" onClick={onClose}>
						Cancel
					</Button>
					<Button type="button" variant="destructive" size="sm" data-testid="abort-turn-confirm" onClick={onConfirm}>
						{copy.action}
					</Button>
				</div>
			</div>
		</div>
	);
}

export function AbortTurnDialog({
	mode,
	onClose,
	onConfirm,
	busy = false,
}: {
	mode: AbortMode | null;
	onClose: () => void;
	onConfirm: (mode: AbortMode) => void;
	busy?: boolean;
}) {
	useEffect(() => {
		if (mode === null) return;
		const onKeyDown = (event: KeyboardEvent) => {
			if (belongsToLayoutAccent(event)) return;
			if (event.key === "Escape") {
				event.preventDefault();
				event.stopPropagation();
				onClose();
			}
		};
		document.addEventListener("keydown", onKeyDown);
		return () => document.removeEventListener("keydown", onKeyDown);
	}, [mode, onClose]);

	if (mode === null || typeof document === "undefined") return null;
	return createPortal(
		<AbortTurnBody mode={mode} onClose={onClose} onConfirm={() => onConfirm(mode)} busy={busy} />,
		document.body,
	);
}
