"use client";

import { cn } from "@/lib/utils";
import { isCertain, type WritingSlip } from "@/src/core";
import type { SlipProgress } from "@/components/writing/slip-panel";

export function MarkedText({
	text,
	slips,
	progress,
	active,
	languageTag,
	onPick,
}: {
	text: string;
	slips: readonly WritingSlip[];
	progress: Readonly<Record<string, SlipProgress>>;
	active: string | null;
	languageTag: string;
	onPick: (id: string) => void;
}) {
	const pieces: React.ReactNode[] = [];
	let at = 0;
	slips.forEach((slip, i) => {
		const state = progress[slip.id]!;
		pieces.push(text.slice(at, slip.start));
		pieces.push(
			<button
				key={slip.id}
				type="button"
				onClick={() => onPick(slip.id)}
				aria-current={active === slip.id ? "true" : undefined}
				aria-label={`Spot ${i + 1}: ${state.state === "fixed" ? `${state.attempt}, fixed` : slip.found}`}
				className={cn(
					"inline rounded-sm px-0.5 text-start underline decoration-2 underline-offset-6 [box-decoration-break:clone]",
					state.state === "fixed" && "text-teal-2 decoration-[var(--q-teal-line)]",
					state.state === "left" && "text-ink-2 decoration-dotted decoration-[var(--q-ink-4)]",
					state.state === "open" &&
						(isCertain(slip) ? "decoration-[var(--q-miss)]" : "decoration-dotted decoration-[var(--q-ink-3)]"),
					active === slip.id ? "bg-well-2" : "hover:bg-well",
				)}
				data-testid="slip-mark"
				data-state={state.state}
			>
				{state.state === "fixed" ? state.attempt : text.slice(slip.start, slip.end)}
			</button>,
		);
		at = slip.end;
	});
	pieces.push(text.slice(at));
	return (
		<p
			lang={languageTag}
			className="text-pretty whitespace-pre-wrap font-prose text-xl leading-[1.9] text-foreground [overflow-wrap:anywhere]"
			data-testid="marked-text"
		>
			{pieces}
		</p>
	);
}
