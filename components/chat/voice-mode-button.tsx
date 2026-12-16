"use client";

import { AudioLinesIcon, SquareIcon } from "lucide-react";
import { CapLabel } from "@/components/ui/cap-label";
import { Hint } from "@/components/ui/hint";
import { blurAfterPointerClick } from "@/components/focus-hygiene";
import { cn } from "@/lib/utils";
import { setVoiceMode, type VoiceMode } from "@/components/chat/use-voice-mode";
import { stopVoiceReply } from "@/components/chat/voice-queue";

const CHIP =
	"q-hit flex h-7 shrink-0 items-center justify-center gap-1.5 rounded-md border bg-card px-2.5 text-xs sm:px-3 shadow-raise transition-colors";
const CHIP_IDLE = "border-border/50 text-muted-foreground hover:border-border hover:text-foreground";
const ROUND =
	"q-hit flex size-8 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-well hover:text-foreground";

export function VoiceModeButton({
	voice,
	answerByVoice,
	compact = false,
}: {
	voice: VoiceMode;
	answerByVoice: boolean;
	compact?: boolean;
}) {
	const hint = voice.on
		? "Stop reading replies aloud"
		: answerByVoice
			? "Read replies aloud, then listen for your answer"
			: "Read replies aloud";
	const toggleClass = compact
		? cn(ROUND, voice.on ? "bg-teal/10 text-teal-2" : "text-ink-3")
		: cn(CHIP, voice.on ? "border-teal/40 text-teal-2 hover:border-teal" : CHIP_IDLE);
	return (
		<div className={cn("flex shrink-0 items-center", compact ? "gap-0.5" : "gap-2")}>
			<Hint label={hint} side="top">
				<button
					type="button"
					data-testid="voice-mode"
					aria-pressed={voice.on}
					aria-label="Voice mode"
					onClick={(event) => {
						blurAfterPointerClick(event);
						setVoiceMode(!voice.on);
					}}
					className={toggleClass}
				>
					<AudioLinesIcon
						className={cn(compact ? "size-4" : "size-3.5", voice.speaking && "animate-pulse")}
						aria-hidden="true"
					/>
					{!compact && <CapLabel className="max-sm:hidden">Voice</CapLabel>}
				</button>
			</Hint>
			{voice.speaking && (
				<Hint label="Stop this reply" side="top">
					<button
						type="button"
						data-testid="voice-stop"
						aria-label="Stop this reply"
						onClick={(event) => {
							blurAfterPointerClick(event);
							stopVoiceReply();
						}}
						className={compact ? cn(ROUND, "text-ink-3") : cn(CHIP, CHIP_IDLE)}
					>
						<SquareIcon className="size-3" aria-hidden="true" />
						{!compact && <CapLabel className="max-sm:hidden">Stop</CapLabel>}
					</button>
				</Hint>
			)}
		</div>
	);
}
