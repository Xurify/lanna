"use client";

import { useEffect, useState, type RefObject } from "react";
import { Loader2Icon, MicIcon, SquareIcon } from "lucide-react";
import { CapLabel } from "@/components/ui/cap-label";
import { Hint } from "@/components/ui/hint";
import type { Dictation } from "@/components/use-dictation";
import { cn } from "@/lib/utils";

const BARS = 80;
const BAR_EVERY_MS = 60;

function Waveform({ level }: { level: RefObject<number> }) {
	const [levels, setLevels] = useState<readonly number[]>(() => Array.from({ length: BARS }, () => 0));
	useEffect(() => {
		const timer = setInterval(() => setLevels((shown) => [...shown.slice(1), level.current]), BAR_EVERY_MS);
		return () => clearInterval(timer);
	}, [level]);
	return (
		<div
			aria-hidden
			data-testid="dictation-meter"
			className="flex h-5 min-w-0 flex-1 items-center justify-end gap-0.5 overflow-hidden"
		>
			{levels.map((loudness, index) => (
				<span
					key={index}
					className="w-0.5 shrink-0 rounded-full bg-teal"
					style={{ height: `${12 + loudness * 88}%`, opacity: 0.35 + loudness * 0.65 }}
				/>
			))}
		</div>
	);
}

function Listening({ dictation }: { dictation: Dictation }) {
	const writing = dictation.phase === "writing";
	return (
		<div className="flex w-full min-w-0 items-center gap-3" data-testid="dictation-bar">
			<Hint label="Stop and write it down. Esc throws it away." side="top">
				<button
					type="button"
					onClick={dictation.toggle}
					disabled={writing}
					data-testid="dictation-toggle"
					className="q-hit flex h-8 shrink-0 items-center gap-1.5 rounded-md bg-teal-wash px-2.5 font-ui text-xs font-medium text-teal-2 outline-none transition-colors hover:bg-well focus-visible:ring-2 focus-visible:ring-teal"
				>
					{writing ? (
						<Loader2Icon aria-hidden className="size-3.5 animate-spin" />
					) : (
						<SquareIcon aria-hidden className="size-3 fill-current" />
					)}
					<CapLabel>{writing ? "Writing it down…" : "Stop"}</CapLabel>
				</button>
			</Hint>
			{!writing && <Waveform level={dictation.level} />}
		</div>
	);
}

export function DictationButton({ dictation, iconOnly = false }: { dictation: Dictation; iconOnly?: boolean }) {
	if (dictation.active) return <Listening dictation={dictation} />;
	const { needsKey, toggle } = dictation;
	const label = needsKey ? "Set up dictation" : "Dictate";
	return (
		<Hint
			label={needsKey ? "Dictation needs a Deepgram, ElevenLabs or Groq key" : label}
			action={needsKey ? undefined : "toggle-dictation"}
			side="top"
		>
			<button
				type="button"
				onClick={toggle}
				aria-label={label}
				data-testid="dictation-toggle"
				className={cn(
					"q-hit flex h-8 min-w-8 shrink-0 items-center justify-center gap-1.5 rounded-md font-ui text-xs text-ink-2 outline-none transition-colors hover:bg-well hover:text-foreground focus-visible:ring-2 focus-visible:ring-teal",
					!iconOnly && "px-2.5",
				)}
			>
				<MicIcon aria-hidden className="size-4 shrink-0" />
				{!iconOnly && <CapLabel className="whitespace-nowrap max-sm:hidden">{label}</CapLabel>}
			</button>
		</Hint>
	);
}
