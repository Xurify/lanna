"use client";

import { useEffect, useRef } from "react";
import {
	ArrowUpIcon,
	AudioLinesIcon,
	EyeIcon,
	EyeOffIcon,
	LoaderCircleIcon,
	MessageSquareTextIcon,
	MicIcon,
	PauseIcon,
	PlusIcon,
	RotateCcwIcon,
	SnailIcon,
	SquareIcon,
	Volume2Icon,
	XIcon,
} from "lucide-react";
import { CapLabel } from "@/components/ui/cap-label";
import { Hint } from "@/components/ui/hint";
import { blurAfterPointerClick } from "@/components/focus-hygiene";
import { cn } from "@/lib/utils";
import type { VoiceMicLanguage, VoicePiece, VoiceSttEngine } from "@/src/core";
import type { BoundVoiceChat } from "@/components/chat/voice-session";

type DockState = "paused" | "listening" | "speaking" | "thinking" | "ready";

interface VoiceDockProps {
	chat: BoundVoiceChat | null;
	speaking: boolean;
	currentPiece: VoicePiece | null;
	targetPieces: readonly VoicePiece[];
	pausedReason: string | null;
	pageLabel: string | null;
	thinking: boolean;
	dictationPhase: "idle" | "connecting" | "recording" | "stopping";
	sttEngine: VoiceSttEngine | null;
	heardPreview: string;
	needsMicSetup: boolean;
	micLanguage: VoiceMicLanguage;
	targetLanguageCode: string;
	targetLanguageName: string;
	slowTarget: boolean;
	shareScreen: boolean;
	canReplay: boolean;
	error: string | null;
	onTalk: () => void;
	onStop: () => void;
	onSendNow: () => void;
	onReplay: () => void;
	onReplayPiece: (piece: VoicePiece) => void;
	onReset: () => void;
	onOpenInAsk: () => void;
	onCycleMicLanguage: () => void;
	onToggleSlowTarget: () => void;
	onToggleShareScreen: () => void;
	onClose: () => void;
}

const QUIET_BUTTON =
	"q-hit lanna-press grid size-9 shrink-0 place-items-center rounded-full text-ink-2 transition-colors hover:bg-well hover:text-foreground";
const PILL_BUTTON =
	"q-hit lanna-press flex h-7 shrink-0 items-center justify-center rounded-md border border-border/60 bg-card px-2 font-ui text-xs font-medium text-ink-2 transition-colors hover:border-border hover:text-foreground";

export function VoiceDock({
	chat,
	speaking,
	currentPiece,
	targetPieces,
	pausedReason,
	pageLabel,
	thinking,
	dictationPhase,
	sttEngine,
	heardPreview,
	needsMicSetup,
	micLanguage,
	targetLanguageCode,
	targetLanguageName,
	slowTarget,
	shareScreen,
	canReplay,
	error,
	onTalk,
	onStop,
	onSendNow,
	onReplay,
	onReplayPiece,
	onReset,
	onOpenInAsk,
	onCycleMicLanguage,
	onToggleSlowTarget,
	onToggleShareScreen,
	onClose,
}: VoiceDockProps) {
	const listening = dictationPhase !== "idle";
	const state: DockState = pausedReason
		? "paused"
		: listening
			? "listening"
			: speaking
				? "speaking"
				: thinking
					? "thinking"
					: "ready";

	const hasHeard = heardPreview.trim().length > 0;
	const batchMode = sttEngine !== null && sttEngine !== "deepgram";
	const canSendNow = state === "listening" && (hasHeard || (batchMode && dictationPhase === "recording"));
	const hasSession = Boolean(chat || targetPieces.length > 0 || canReplay);
	const dockRef = useRef<HTMLDivElement | null>(null);

	useEffect(() => {
		const element = dockRef.current;
		if (!element) return;
		const syncHeight = () => {
			document.documentElement.style.setProperty("--lanna-voice-dock-h", `${element.offsetHeight}px`);
		};
		syncHeight();
		const observer = typeof ResizeObserver === "function" ? new ResizeObserver(syncHeight) : null;
		observer?.observe(element);
		return () => {
			observer?.disconnect();
			document.documentElement.style.removeProperty("--lanna-voice-dock-h");
		};
	}, []);

	const micLangLabel = micLanguage === "auto" ? "Auto" : micLanguage === "en" ? "EN" : targetLanguageCode.toUpperCase();
	const micLangHint =
		micLanguage === "auto"
			? `Mic language: Auto (click for English or ${targetLanguageName})`
			: micLanguage === "en"
				? `Mic language: English (click for ${targetLanguageName})`
				: `Mic language: ${targetLanguageName} (click for Auto)`;

	return (
		<div
			ref={dockRef}
			className="@container relative z-40 shrink-0 border-t border-line-2 bg-card pb-[env(safe-area-inset-bottom)]"
			role="region"
			aria-label="Lanna Voice"
			data-testid="voice-dock"
			data-state={state}
		>
			<div className="mx-auto flex max-w-4xl items-center gap-2.5 px-3 py-2 @lg:gap-3 @lg:px-5 @2xl:px-6">
				<PrimaryControl
					state={state}
					dictationPhase={dictationPhase}
					canSendNow={canSendNow}
					needsMicSetup={needsMicSetup}
					onTalk={onTalk}
					onStop={onStop}
					onSendNow={onSendNow}
				/>

				<div className="min-w-0 flex-1">
					{state === "speaking" && currentPiece ? (
						<p
							data-testid="voice-dock-caption"
							className={cn(
								"truncate text-[15px] leading-snug font-semibold text-foreground",
								currentPiece.lang === "tutor" ? "font-ui" : "font-prose",
							)}
						>
							{currentPiece.text}
						</p>
					) : state === "listening" ? (
						<p
							data-testid="voice-dock-caption"
							className="flex items-center gap-2 truncate font-ui text-[15px] leading-snug font-semibold text-foreground"
						>
							<span className="size-1.5 shrink-0 animate-pulse rounded-full bg-destructive" aria-hidden="true" />
							<span className="truncate">
								{hasHeard
									? heardPreview
									: dictationPhase === "connecting"
										? "Opening microphone…"
										: dictationPhase === "stopping"
											? batchMode
												? "Transcribing…"
												: "Sending…"
											: "Listening…"}
							</span>
						</p>
					) : state === "thinking" ? (
						<p
							data-testid="voice-dock-caption"
							className="truncate font-ui text-[15px] leading-snug font-semibold text-foreground"
						>
							Answering…
						</p>
					) : (
						<p
							data-testid="voice-dock-title"
							className="truncate font-ui text-[15px] leading-snug font-semibold text-foreground"
						>
							Lanna Voice
						</p>
					)}

					<p className="mt-0.5 flex items-center gap-1.5 font-ui text-[12px] text-ink-2">
						<StatusText
							state={state}
							pausedReason={pausedReason}
							pageLabel={pageLabel}
							shareScreen={shareScreen}
							needsMicSetup={needsMicSetup}
							error={error}
						/>
					</p>
				</div>

				<div className="flex shrink-0 items-center gap-1">
					{state !== "paused" && !needsMicSetup && (
						<Hint label={micLangHint} side="top">
							<button
								type="button"
								data-testid="voice-dock-lang"
								aria-label={micLangHint}
								onClick={(event) => {
									blurAfterPointerClick(event);
									onCycleMicLanguage();
								}}
								className={cn(PILL_BUTTON, micLanguage !== "auto" && "border-teal/40 text-teal-2")}
							>
								<CapLabel>{micLangLabel}</CapLabel>
							</button>
						</Hint>
					)}

					{state !== "paused" && (
						<Hint
							label={slowTarget ? `Slow ${targetLanguageName} phrases on` : `Slow ${targetLanguageName} phrases`}
							side="top"
						>
							<button
								type="button"
								data-testid="voice-dock-slow"
								aria-pressed={slowTarget}
								aria-label={`Slow ${targetLanguageName} phrases`}
								onClick={(event) => {
									blurAfterPointerClick(event);
									onToggleSlowTarget();
								}}
								className={cn(QUIET_BUTTON, "hidden @sm:grid", slowTarget && "bg-teal/10 text-teal-2")}
							>
								<SnailIcon className="size-4" aria-hidden="true" />
							</button>
						</Hint>
					)}

					{state !== "paused" && pageLabel && (
						<Hint
							label={
								shareScreen
									? `Sees ${pageLabel} when you speak (click to turn off)`
									: `Share ${pageLabel} when you speak`
							}
							side="top"
						>
							<button
								type="button"
								data-testid="voice-dock-screen"
								aria-pressed={shareScreen}
								aria-label={`Share ${pageLabel} with Lanna Voice`}
								onClick={(event) => {
									blurAfterPointerClick(event);
									onToggleShareScreen();
								}}
								className={cn(QUIET_BUTTON, "hidden @sm:grid", shareScreen && "text-teal-2")}
							>
								{shareScreen ? (
									<EyeIcon className="size-4" aria-hidden="true" />
								) : (
									<EyeOffIcon className="size-4" aria-hidden="true" />
								)}
							</button>
						</Hint>
					)}

					{state === "speaking" && !needsMicSetup && (
						<Hint label="Interrupt and talk" side="top">
							<button
								type="button"
								data-testid="voice-dock-talk"
								aria-label="Interrupt and talk"
								onClick={(event) => {
									blurAfterPointerClick(event);
									onTalk();
								}}
								className={cn(QUIET_BUTTON, "text-teal-2")}
							>
								<MicIcon className="size-4" aria-hidden="true" />
							</button>
						</Hint>
					)}

					{state === "listening" && canSendNow && (
						<Hint label="Cancel listening (Esc)" side="top">
							<button
								type="button"
								data-testid="voice-dock-stop"
								aria-label="Cancel listening"
								onClick={(event) => {
									blurAfterPointerClick(event);
									onStop();
								}}
								className={QUIET_BUTTON}
							>
								<SquareIcon className="size-3.5" aria-hidden="true" />
							</button>
						</Hint>
					)}

					{state === "ready" && canReplay && (
						<Hint label="Replay last reply" side="top">
							<button
								type="button"
								data-testid="voice-dock-replay"
								aria-label="Replay last reply"
								onClick={(event) => {
									blurAfterPointerClick(event);
									onReplay();
								}}
								className={cn(QUIET_BUTTON, "hidden @md:grid")}
							>
								<RotateCcwIcon className="size-4" aria-hidden="true" />
							</button>
						</Hint>
					)}

					{state !== "paused" && hasSession && (
						<Hint label="Start a new voice question" side="top">
							<button
								type="button"
								data-testid="voice-dock-reset"
								aria-label="Start a new voice question"
								onClick={(event) => {
									blurAfterPointerClick(event);
									onReset();
								}}
								className={cn(QUIET_BUTTON, "hidden @md:grid")}
							>
								<PlusIcon className="size-4" aria-hidden="true" />
							</button>
						</Hint>
					)}

					{chat && (
						<Hint label={chat.ephemeral ? "Save and open in Ask" : "Open in Ask"} side="top">
							<button
								type="button"
								data-testid="voice-dock-chat"
								aria-label={chat.ephemeral ? "Save and open in Ask" : "Open in Ask"}
								onClick={(event) => {
									blurAfterPointerClick(event);
									onOpenInAsk();
								}}
								className={cn(QUIET_BUTTON, "hidden @md:grid")}
							>
								<MessageSquareTextIcon className="size-4" aria-hidden="true" />
							</button>
						</Hint>
					)}

					<Hint label="Turn off Lanna Voice" side="top">
						<button
							type="button"
							data-testid="voice-dock-close"
							aria-label="Turn off Lanna Voice"
							onClick={(event) => {
								blurAfterPointerClick(event);
								onClose();
							}}
							className={QUIET_BUTTON}
						>
							<XIcon className="size-4" aria-hidden="true" />
						</button>
					</Hint>
				</div>
			</div>
			{state !== "paused" && targetPieces.length > 0 && (
				<div
					data-testid="voice-dock-phrases"
					className="mx-auto flex max-w-4xl flex-wrap items-center gap-1.5 px-3 pb-2 @lg:px-5 @2xl:px-6"
				>
					{targetPieces.map((piece, index) => (
						<button
							key={`${piece.lang}-${piece.text}-${index}`}
							type="button"
							data-testid="voice-dock-phrase"
							onClick={(event) => {
								blurAfterPointerClick(event);
								onReplayPiece(piece);
							}}
							aria-label={`Play ${piece.text}`}
							className="q-hit lanna-press inline-flex max-w-full items-center gap-1.5 rounded-full border border-teal/30 bg-teal-wash px-2.5 py-0.5 font-prose text-xs font-medium text-teal-2 transition-colors hover:border-teal/60"
						>
							<Volume2Icon className="size-3 shrink-0" aria-hidden="true" />
							<CapLabel className="overflow-x-clip text-ellipsis whitespace-nowrap">{piece.text}</CapLabel>
						</button>
					))}
				</div>
			)}
		</div>
	);
}

function PrimaryControl({
	state,
	dictationPhase,
	canSendNow,
	needsMicSetup,
	onTalk,
	onStop,
	onSendNow,
}: {
	state: DockState;
	dictationPhase: "idle" | "connecting" | "recording" | "stopping";
	canSendNow: boolean;
	needsMicSetup: boolean;
	onTalk: () => void;
	onStop: () => void;
	onSendNow: () => void;
}) {
	if (state === "paused") {
		return (
			<span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-full bg-well text-ink-3">
				<PauseIcon className="size-4" />
			</span>
		);
	}

	if (state === "listening") {
		if (canSendNow) {
			return (
				<Hint label="Send now" side="top">
					<button
						type="button"
						data-testid="voice-dock-send"
						aria-label="Send spoken message"
						disabled={dictationPhase === "stopping"}
						onClick={(event) => {
							blurAfterPointerClick(event);
							onSendNow();
						}}
						className="q-hit lanna-press grid size-9 shrink-0 place-items-center rounded-full bg-sun text-sun-ink transition-opacity hover:opacity-90 disabled:opacity-60"
					>
						{dictationPhase === "stopping" ? (
							<LoaderCircleIcon className="size-4 animate-spin" aria-hidden="true" />
						) : (
							<ArrowUpIcon className="size-4" aria-hidden="true" />
						)}
					</button>
				</Hint>
			);
		}
		return (
			<Hint label="Stop listening (Esc)" side="top">
				<button
					type="button"
					data-testid="voice-dock-stop"
					aria-label="Stop listening"
					disabled={dictationPhase === "stopping"}
					onClick={(event) => {
						blurAfterPointerClick(event);
						onStop();
					}}
					className="q-hit lanna-press grid size-9 shrink-0 place-items-center rounded-full bg-destructive/10 text-destructive transition-colors hover:bg-destructive/20"
				>
					{dictationPhase === "stopping" ? (
						<LoaderCircleIcon className="size-4 animate-spin" aria-hidden="true" />
					) : (
						<MicIcon className="size-4" aria-hidden="true" />
					)}
				</button>
			</Hint>
		);
	}

	if (state === "speaking" || state === "thinking") {
		return (
			<Hint label={state === "speaking" ? "Stop speaking (Esc)" : "Stop answering"} side="top">
				<button
					type="button"
					data-testid="voice-dock-stop"
					aria-label={state === "speaking" ? "Stop speaking" : "Stop answering"}
					onClick={(event) => {
						blurAfterPointerClick(event);
						onStop();
					}}
					className="q-hit lanna-press grid size-9 shrink-0 place-items-center rounded-full bg-well text-foreground transition-colors hover:bg-well-2"
				>
					{state === "thinking" ? (
						<LoaderCircleIcon className="size-4 animate-spin text-teal-2" aria-hidden="true" />
					) : (
						<SquareIcon className="size-3.5 fill-current" aria-hidden="true" />
					)}
				</button>
			</Hint>
		);
	}

	return (
		<Hint label={needsMicSetup ? "Add a speech-to-text key to talk" : "Talk to Lanna"} side="top">
			<button
				type="button"
				data-testid="voice-dock-talk"
				aria-label={needsMicSetup ? "Set up microphone" : "Talk to Lanna"}
				onClick={(event) => {
					blurAfterPointerClick(event);
					onTalk();
				}}
				className={cn(
					"q-hit lanna-press grid size-9 shrink-0 place-items-center rounded-full transition-colors",
					needsMicSetup
						? "bg-well text-ink-2 hover:text-foreground"
						: "bg-teal text-primary-foreground hover:bg-teal-2",
				)}
			>
				{needsMicSetup ? (
					<AudioLinesIcon className="size-4" aria-hidden="true" />
				) : (
					<MicIcon className="size-4" aria-hidden="true" />
				)}
			</button>
		</Hint>
	);
}

function StatusText({
	state,
	pausedReason,
	pageLabel,
	shareScreen,
	needsMicSetup,
	error,
}: {
	state: DockState;
	pausedReason: string | null;
	pageLabel: string | null;
	shareScreen: boolean;
	needsMicSetup: boolean;
	error: string | null;
}) {
	if (state === "paused") {
		return (
			<span data-testid="voice-dock-status" className="truncate text-ink-2">
				Paused during {pausedReason}
				<span className="hidden @md:inline"> · resumes when you leave</span>
			</span>
		);
	}
	if (error) {
		return (
			<span data-testid="voice-dock-status" role="status" className="truncate text-miss">
				{error}
			</span>
		);
	}
	if (state === "speaking") {
		return (
			<span data-testid="voice-dock-status" className="truncate text-teal-2">
				Lanna Voice · Speaking
			</span>
		);
	}
	if (state === "listening") {
		return (
			<span data-testid="voice-dock-status" className="truncate text-destructive">
				Lanna Voice · Listening
			</span>
		);
	}
	if (state === "thinking") {
		return (
			<span data-testid="voice-dock-status" className="truncate text-teal-2">
				Lanna Voice · Answering
			</span>
		);
	}
	if (needsMicSetup) {
		return (
			<span data-testid="voice-dock-status" className="truncate text-ink-2">
				Replies read aloud
				<span className="hidden @md:inline"> · Add a voice key to talk</span>
			</span>
		);
	}
	return (
		<span data-testid="voice-dock-status" className="truncate text-ink-2">
			{pageLabel && shareScreen ? `Ready · Sees ${pageLabel}` : "Ready to talk"}
		</span>
	);
}
