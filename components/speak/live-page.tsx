"use client";

import { useEffect, useRef, useState } from "react";
import { SpeakHeader } from "@/components/speak/speak-header";
import { LiveContacts } from "@/components/speak/live-contacts";
import { LoaderCircleIcon, MicIcon } from "lucide-react";
import { LiveCall, type LivePhase } from "@/components/speak/live-session";
import { LivePlayer } from "@/components/speak/live-player";
import type { RescueOpened } from "@/components/speak/rescue-panel";
import { CapLabel } from "@/components/ui/cap-label";
import { ChoiceMenu } from "@/components/ui/choice-menu";
import { SessionReport } from "@/components/speak/session-report";
import { SourcesNote } from "@/components/sources/sources-note";
import { RescueDrill } from "@/components/speak/rescue-drill";
import { PRIMARY } from "@/components/ui/learn-buttons";
import {
	liveProviderLabel,
	type LiveCallInput,
	type LivePageData,
	type LiveProviderId,
	type LiveStart,
	type LiveTalkResult,
	type LiveToolEvent,
	type LiveTurn,
} from "@/src/core";

const NONE_OPENED: RescueOpened = { started: [], shown: [] };

type Target = { kind: "scene" | "island"; ref: string; title: string } | null;

function friendlyLiveError(error: unknown): string {
	if (error instanceof DOMException && (error.name === "NotAllowedError" || error.name === "PermissionDeniedError")) {
		return "The browser did not allow the microphone. Allow microphone access in the address bar and try again.";
	}
	const message = error instanceof Error ? error.message : String(error);
	if (/NotAllowedError|Permission denied|PermissionDeniedError/i.test(message)) {
		return "The browser did not allow the microphone. Allow microphone access in the address bar and try again.";
	}
	if (/NotFoundError|Requested device not found/i.test(message)) {
		return "No microphone was found on this device.";
	}
	if (/Failed to fetch|NetworkError|Load failed|fetch failed/i.test(message)) {
		return "Could not reach the server. Check your connection and try again.";
	}
	return message;
}

export function LivePage({ initial, target }: { initial: LivePageData; target: Target }) {
	const page = initial;
	const [phase, setPhase] = useState<"pick" | "ready" | "call" | "report">(target ? "ready" : "pick");
	const [retryTarget, setRetryTarget] = useState<Target>(target);
	const [start, setStart] = useState<LiveStart | null>(null);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [speaker, setSpeaker] = useState<"tutor" | "learner" | null>(null);
	const [notice, setNotice] = useState("");
	const [callPhase, setCallPhase] = useState<LivePhase>("connecting");
	const [turns, setTurns] = useState<LiveTurn[]>([]);
	const [hint, setHint] = useState<LiveToolEvent | null>(null);
	const [used, setUsed] = useState<string[]>([]);
	const [opened, setOpened] = useState<RescueOpened>(NONE_OPENED);
	const openedRef = useRef<RescueOpened>(NONE_OPENED);
	const [level, setLevel] = useState(0);
	const [elapsed, setElapsed] = useState(0);
	const [result, setResult] = useState<LiveTalkResult | null>(null);
	const [engine, setEngine] = useState<LiveProviderId | null>(page.availability.provider ?? null);
	const enabled = page.availability.options.filter((o) => o.enabled);
	const call = useRef<LiveCall | null>(null);
	const startedAt = useRef(0);

	useEffect(() => {
		if (phase !== "call" || !start || call.current) return;
		startedAt.current = Date.now();
		const live = new LiveCall(start, {
			onPhase: (p) => setCallPhase(p),
			onTurns: setTurns,
			onLevel: setLevel,
			onSpeaker: setSpeaker,
			onNotice: setNotice,
			onTool: (event) => {
				if (event.tool === "prompt_repair") setHint(event);
				if (event.tool === "vault_word_used" && event.lemma)
					setUsed((current) => (current.includes(event.lemma!) ? current : [...current, event.lemma!]));
			},
			onFinish: (input, reason) => {
				if (!input) {
					if (reason === "You ended the talk.") setError(null);
					else if (reason === "The call disconnected before starting.") setError(reason);
					else setError("Nothing was heard, so there is nothing to read. Check the microphone and try again.");
					setPhase("pick");
					return;
				}
				void save(input, reason);
			},
		});
		call.current = live;
		live.begin().catch((failure: unknown) => {
			call.current = null;
			setError(friendlyLiveError(failure));
			setPhase("pick");
		});
	}, [phase, start]);

	useEffect(() => {
		if (phase !== "call" || callPhase === "ended") return;
		const timer = setInterval(() => setElapsed(Math.floor((Date.now() - startedAt.current) / 1000)), 500);
		return () => clearInterval(timer);
	}, [phase, callPhase]);

	useEffect(() => () => call.current?.abort(), []);

	async function save(input: LiveCallInput, reason: string) {
		void reason;
		setPhase("report");
		try {
			const response = await fetch("/api/speak/live/end", {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ ...input, rescue: openedRef.current, tz: new Date().getTimezoneOffset() }),
			});
			const data = (await response.json().catch(() => ({}))) as LiveTalkResult & { message?: string };
			if (!response.ok || !data.report) {
				throw new Error(data.message ?? "Could not prepare the report. Try again.");
			}
			setResult(data);
		} catch (failure) {
			setError(friendlyLiveError(failure));
			setResult(null);
			setPhase("pick");
		} finally {
			call.current = null;
		}
	}

	async function beginCall(kind: "scene" | "island", ref: string, title?: string) {
		setRetryTarget({ kind, ref, title: title ?? "" });
		setBusy(true);
		setError(null);
		try {
			const response = await fetch("/api/speak/live", {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ kind, ref, provider: engine ?? undefined }),
			});
			const data = (await response.json().catch(() => ({}))) as LiveStart & { message?: string };
			if (!response.ok || !data.token) {
				throw new Error(data.message ?? "Could not start the call. Try again.");
			}
			setStart(title ? { ...data, title } : data);
			setTurns([]);
			setHint(null);
			setUsed([]);
			openRescue(NONE_OPENED);
			setElapsed(0);
			setCallPhase("connecting");
			setPhase("call");
		} catch (failure) {
			setError(friendlyLiveError(failure));
		} finally {
			setBusy(false);
		}
	}

	function openRescue(next: RescueOpened) {
		openedRef.current = next;
		setOpened(next);
	}

	const endCall = () => void call.current?.finish("You ended the talk.");

	if (result) {
		return (
			<SessionReport
				report={result.report}
				next={result.next}
				againHref={result.report.kind === "island" ? `/speak/islands?id=${result.report.ref}` : "/speak/live"}
				onAgain={() => {
					const againTarget = start
						? { kind: start.kind, ref: start.ref, title: start.title }
						: result.report.kind === "scene" || result.report.kind === "island"
							? { kind: result.report.kind, ref: result.report.ref, title: result.report.title }
							: null;
					setResult(null);
					setTurns([]);
					setHint(null);
					setUsed([]);
					openRescue(NONE_OPENED);
					setElapsed(0);
					setStart(null);
					if (againTarget) {
						setRetryTarget(againTarget);
						setPhase("ready");
						void beginCall(againTarget.kind, againTarget.ref, againTarget.title);
					} else {
						setPhase("pick");
					}
				}}
			/>
		);
	}

	if (phase === "report" && !result) {
		return (
			<div className="mx-auto flex min-h-[60vh] max-w-3xl items-center justify-center px-5">
				<p role="status" className="flex items-center gap-3 font-ui text-sm text-ink-3" data-testid="live-preparing">
					<LoaderCircleIcon className="size-5 animate-spin" strokeWidth={1.6} aria-hidden="true" />
					<CapLabel>Preparing your report…</CapLabel>
				</p>
			</div>
		);
	}

	if (phase === "call" && start) {
		return (
			<LivePlayer
				title={start.title}
				turns={turns}
				hint={hint}
				used={used}
				vault={start.vault}
				level={level}
				speaker={speaker}
				elapsed={elapsed}
				phase={callPhase === "ended" ? "ending" : callPhase}
				notice={callPhase === "ending" && !notice ? "Reading the talk…" : notice}
				lang={start.language}
				rescue={start.rescue}
				opened={opened}
				onStart={(id) => openRescue({ ...openedRef.current, started: [...openedRef.current.started, id] })}
				onShow={(id) => openRescue({ ...openedRef.current, shown: [...openedRef.current.shown, id] })}
				onEnd={endCall}
			/>
		);
	}

	if (phase === "ready" && (start || retryTarget)) {
		const title = start?.title ?? retryTarget?.title ?? "";
		return (
			<div className="mx-auto max-w-3xl px-5 pt-[5vh] pb-24">
				<SpeakHeader
					title={title}
					back={{ href: "/speak/live", label: "Live call" }}
					lead="The tutor asks about the topic and answers what you actually said. Either of you can interrupt. If a word will not come, Stuck? names a move to try before it gives you any words."
				/>
				{enabled.length > 1 ? (
					<div className="mt-4 flex flex-wrap items-center gap-2" data-testid="live-engine-picker">
						<span className="font-ui text-[12px] text-ink-3">Voice</span>
						<ChoiceMenu
							quiet
							value={engine ?? enabled[0]!.id}
							options={enabled.map((option) => ({ value: option.id, label: option.label }))}
							onChange={(next) => setEngine(next as LiveProviderId)}
							ariaLabel="Voice engine"
						/>
					</div>
				) : (
					<p className="mt-2 font-ui text-[12px] text-ink-3" data-testid="live-engine">
						Voice: {liveProviderLabel(engine ?? start?.provider ?? page.availability.provider ?? "phonic")}
					</p>
				)}
				<div className="mt-5 flex flex-wrap items-center gap-3">
					<button
						type="button"
						disabled={busy}
						onClick={() => {
							if (start) {
								setTurns([]);
								setHint(null);
								setUsed([]);
								openRescue(NONE_OPENED);
								setElapsed(0);
								setCallPhase("connecting");
								setPhase("call");
							} else if (retryTarget) void beginCall(retryTarget.kind, retryTarget.ref, retryTarget.title);
						}}
						className={PRIMARY}
						data-testid="live-start"
					>
						{busy ? <LoaderCircleIcon className="size-4 animate-spin" /> : <MicIcon className="size-4" />}
						{busy ? "Connecting…" : "Start the call"}
					</button>
					<p className="font-prose text-[13px] text-ink-3">Your browser will ask for the microphone.</p>
				</div>
				{error && (
					<p role="alert" className="mt-4 max-w-prose font-prose text-[14px] text-destructive">
						{error}
					</p>
				)}
			</div>
		);
	}

	const blocked = (
		<div className="rounded-xl bg-well p-4" data-testid="live-unavailable">
			<p className="font-ui text-[13px] font-[600] text-ink-2">
				{page.availability.missing === "language" ? "Not in this language" : "Needs a key"}
			</p>
			<p className="mt-1 max-w-prose font-prose text-[14px] text-ink-2">{page.availability.reason}</p>
		</div>
	);
	const voice =
		enabled.length > 1 ? (
			<div className="flex flex-wrap items-center gap-2" data-testid="live-engine-picker">
				<span className="font-ui text-[12px] text-ink-3">Voice</span>
				<ChoiceMenu
					quiet
					value={engine ?? enabled[0]!.id}
					options={enabled.map((option) => ({ value: option.id, label: option.label }))}
					onChange={(next) => setEngine(next as LiveProviderId)}
					ariaLabel="Voice engine"
				/>
			</div>
		) : (
			<p className="font-ui text-[12px] text-ink-3" data-testid="live-engine">
				Voice: {enabled[0]?.label}
			</p>
		);
	return (
		<div className="mx-auto max-w-3xl px-5 pt-[5vh] pb-24">
			<SpeakHeader
				title="Live call"
				lead="Talk freely; either of you can interrupt. When you hang up, you see what to repair and the fillers to reach for next time."
			/>

			{error && (
				<div
					role="alert"
					className="mt-5 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 font-prose text-[14px] text-destructive"
				>
					{error}
				</div>
			)}

			<LiveContacts
				page={page}
				busy={busy}
				onCall={(kind, ref, title) => void beginCall(kind, ref, title)}
				engine={voice}
				blocked={blocked}
			/>

			<RescueDrill moves={page.rescue} lang={page.lang} />

			<p className="mt-10 max-w-2xl font-ui text-[12px] text-ink-3">
				Live talk runs on your own key, on {enabled.length > 1 ? "either engine" : "the engine you have a key for"}:{" "}
				Phonic-1 or OpenAI Realtime. Both voices are generated during the call; the transcript and the report stay on
				this computer.
			</p>

			<SourcesNote feature="speak-live" className="mt-14" />
		</div>
	);
}
