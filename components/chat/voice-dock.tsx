"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import {
	ArrowUpIcon,
	AudioLinesIcon,
	LoaderCircleIcon,
	MicIcon,
	PauseIcon,
	RotateCcwIcon,
	SquareIcon,
	XIcon,
} from "lucide-react";
import { Hint } from "@/components/ui/hint";
import { blurAfterPointerClick } from "@/components/focus-hygiene";
import { cn } from "@/lib/utils";
import type { VoicePiece } from "@/src/core";
import type { BoundVoiceChat } from "@/components/chat/voice-session";

type DockState = "paused" | "listening" | "speaking" | "thinking" | "ready";

interface VoiceDockProps {
	chat: BoundVoiceChat;
	speaking: boolean;
	currentPiece: VoicePiece | null;
	pausedReason: string | null;
	thinking: boolean;
	dictationPhase: "idle" | "connecting" | "recording" | "stopping";
	heardPreview: string;
	needsMicSetup: boolean;
	canReplay: boolean;
	error: string | null;
	onTalk: () => void;
	onStop: () => void;
	onSendNow: () => void;
	onReplay: () => void;
	onClose: () => void;
}

const QUIET_BUTTON =
	"q-hit lanna-press grid size-9 shrink-0 place-items-center rounded-full text-ink-2 transition-colors hover:bg-well hover:text-foreground";

export function VoiceDock({
	chat,
	speaking,
	currentPiece,
	pausedReason,
	thinking,
	dictationPhase,
	heardPreview,
	needsMicSetup,
	canReplay,
	error,
	onTalk,
	onStop,
	onSendNow,
	onReplay,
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
	const chatHref = `/chat/${encodeURIComponent(chat.id)}`;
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

	return (
		<div
			ref={dockRef}
			className="@container relative z-40 shrink-0 border-t border-line-2 bg-card pb-[env(safe-area-inset-bottom)]"
			role="region"
			aria-label="Tutor voice mode"
			data-testid="voice-dock"
			data-state={state}
		>
			<div className="mx-auto flex max-w-4xl items-center gap-2.5 px-3 py-2 @lg:gap-3 @lg:px-5 @2xl:px-6">
				<PrimaryControl
					state={state}
					dictationPhase={dictationPhase}
					hasHeard={hasHeard}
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
											? "Sending…"
											: "Listening…"}
							</span>
						</p>
					) : state === "thinking" ? (
						<p
							data-testid="voice-dock-caption"
							className="truncate font-ui text-[15px] leading-snug font-semibold text-foreground"
						>
							Tutor is answering…
						</p>
					) : (
						<Link
							href={chatHref}
							data-testid="voice-dock-chat"
							className="block truncate font-ui text-[15px] leading-snug font-semibold text-foreground hover:underline"
						>
							{chat.title}
						</Link>
					)}

					<p className="mt-0.5 flex items-center gap-1.5 font-ui text-[12px] text-ink-2">
						{(state === "speaking" || state === "listening" || state === "thinking") && (
							<>
								<Link
									href={chatHref}
									data-testid="voice-dock-chat"
									className="truncate hover:text-foreground hover:underline"
								>
									{chat.title}
								</Link>
								<span aria-hidden="true" className="shrink-0 text-ink-3">
									·
								</span>
							</>
						)}
						<StatusText state={state} pausedReason={pausedReason} needsMicSetup={needsMicSetup} error={error} />
					</p>
				</div>

				<div className="flex shrink-0 items-center gap-1">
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

					{state === "listening" && hasHeard && (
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
								className={QUIET_BUTTON}
							>
								<RotateCcwIcon className="size-4" aria-hidden="true" />
							</button>
						</Hint>
					)}

					<Hint label="Turn off voice mode" side="top">
						<button
							type="button"
							data-testid="voice-dock-close"
							aria-label="Turn off voice mode"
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
		</div>
	);
}

function PrimaryControl({
	state,
	dictationPhase,
	hasHeard,
	needsMicSetup,
	onTalk,
	onStop,
	onSendNow,
}: {
	state: DockState;
	dictationPhase: "idle" | "connecting" | "recording" | "stopping";
	hasHeard: boolean;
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
		if (hasHeard) {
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
		<Hint label={needsMicSetup ? "Set up Deepgram to talk" : "Talk to tutor"} side="top">
			<button
				type="button"
				data-testid="voice-dock-talk"
				aria-label={needsMicSetup ? "Set up microphone" : "Talk to tutor"}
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
	needsMicSetup,
	error,
}: {
	state: DockState;
	pausedReason: string | null;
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
			<span data-testid="voice-dock-status" className="shrink-0 font-medium text-teal-2">
				Speaking
			</span>
		);
	}
	if (state === "listening") {
		return (
			<span data-testid="voice-dock-status" className="shrink-0 font-medium text-destructive">
				Listening
			</span>
		);
	}
	if (state === "thinking") {
		return (
			<span data-testid="voice-dock-status" className="shrink-0 font-medium text-teal-2">
				Answering
			</span>
		);
	}
	return (
		<span data-testid="voice-dock-status" className="truncate text-ink-2">
			{needsMicSetup ? "Replies read aloud" : "Voice ready"}
		</span>
	);
}
