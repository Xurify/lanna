"use client";

import dynamic from "next/dynamic";
import { useId, useState } from "react";
import { ChevronDownIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export const FEATURE_SOURCE_COUNTS: Record<string, number> = {
	"speed-fast": 9,
	"speed-reread": 5,
	lesson: 13,
	review: 6,
	listen: 5,
	"cheatsheet-listen": 2,
	read: 14,
	watch: 10,
	speak: 5,
	"speak-freestyle": 9,
	"speak-live": 5,
	"ear-gym": 5,
	"sound-notes": 14,
	"rhythmic-law": 3,
	line: 5,
	mixups: 8,
	placement: 6,
	"word-check": 19,
	plan: 3,
	outside: 6,
	milestones: 12,
	hours: 4,
	habit: 15,
	"where-you-are": 9,
	"difficulty-ladder": 7,
};

const SourcesNoteBody = dynamic(
	() => import("@/components/sources/sources-note-body").then((module) => module.SourcesNoteBody),
	{ ssr: false },
);

export function SourcesNote({ feature, className }: { feature: string; className?: string }) {
	const [open, setOpen] = useState(false);
	const id = useId();
	const count = FEATURE_SOURCE_COUNTS[feature];
	if (count === undefined) return null;
	return (
		<section
			className={cn("border-t border-[var(--q-line)] pt-3", className)}
			data-testid="sources-note"
			data-feature={feature}
		>
			<button
				type="button"
				onClick={() => setOpen((wasOpen) => !wasOpen)}
				aria-expanded={open}
				aria-controls={id}
				className="flex w-full items-center justify-between gap-3 rounded-md py-1 text-left font-ui text-[13px] font-[550] text-ink-3 hover:text-ink-2 pointer-coarse:min-h-11"
			>
				<span>
					Why this works <span className="font-normal">· {count} sources</span>
				</span>
				<ChevronDownIcon
					className={cn("size-4 shrink-0 transition-transform duration-150 ease-out", open && "rotate-180")}
					strokeWidth={1.6}
					aria-hidden="true"
				/>
			</button>
			{open && <SourcesNoteBody feature={feature} id={id} />}
		</section>
	);
}
