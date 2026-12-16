"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2Icon, MicIcon } from "lucide-react";
import { useModelCatalog } from "@/components/model-catalog-hook";
import { useSettingsDialog } from "@/components/settings/settings-context";
import { CapLabel } from "@/components/ui/cap-label";
import { Hint } from "@/components/ui/hint";
import { setDictationActive } from "@/components/dictation-active";
import { createAudioContext } from "@/components/audio-unlock";
import { useActiveLanguage } from "@/components/speech";
import { encodeWav } from "@/components/speak/recorder";
import { reportVoiceUsage } from "@/components/voice-usage-report";
import { useVoiceMicLanguage, useVoiceSttEngine } from "@/components/chat/voice-setting";
import {
	resolveDictationEngine,
	SPEAKING_RMS,
	sttLanguageFor,
	type VoiceSttEngine,
	type VoiceSttEngineChoice,
} from "@/src/core";

// Deepgram closes a streaming connection that is idle for 10 s.
// getUserMedia cannot be called ahead of time without keeping the microphone indicator lit.

// Deepgram closes a streaming socket that receives no audio; silence streams too
// (the worklet never pauses), so no KeepAlive is needed.
const DG_URL =
	"wss://api.deepgram.com/v1/listen" +
	"?model=nova-3" +
	"&encoding=linear16" +
	"&channels=1" +
	"&smart_format=true" +
	"&punctuate=true" +
	"&endpointing=300";

const DG_DEFAULT_SAMPLE_RATE = 16_000;

export function deepgramUrl(languageCode: string, sampleRate = DG_DEFAULT_SAMPLE_RATE): string {
	return `${DG_URL}&sample_rate=${Math.round(sampleRate)}&language=${encodeURIComponent(languageCode)}`;
}

const METER_FLOOR_DB = -50;
const METER_CEILING_DB = -10;
const METER_TICK_MS = 60;
const METER_CELLS = 48;

const DEEPGRAM_KEY_ID = "DEEPGRAM_API_KEY";
const MAX_BATCH_FRAMES = 16_000;

const ENGINE_KEY_ID: Record<VoiceSttEngineChoice, string> = {
	auto: DEEPGRAM_KEY_ID,
	deepgram: "DEEPGRAM_API_KEY",
	elevenlabs: "ELEVENLABS_API_KEY",
	groq: "GROQ_API_KEY",
};

const DICTATION_KEYLESS = "Dictation needs a speech-to-text key (Deepgram, ElevenLabs, or Groq)";

function missingEngineMessage(preferred: VoiceSttEngineChoice): string {
	if (preferred === "elevenlabs") return "Add an ElevenLabs key in Settings → API keys";
	if (preferred === "deepgram") return "Add a Deepgram key in Settings → API keys";
	if (preferred === "groq") return "Add a Groq key in Settings → API keys";
	return DICTATION_KEYLESS;
}

async function mintFreshToken(): Promise<string> {
	const res = await fetch("/api/stt/token");
	const data = (await res.json()) as { token?: string; message?: string };
	if (!res.ok || !data.token) {
		if (res.status === 503) throw new Error(DICTATION_KEYLESS);
		throw new Error(data.message ?? `token route ${res.status}`);
	}
	return data.token;
}

const WARM_TOKEN_TTL_MS = 3 * 60_000;

type WarmMinter = { mint: () => Promise<string>; refresh: (ready: boolean) => void };

export function createWarmMinter(
	mint: () => Promise<string>,
	now: () => number = Date.now,
	ttlMs: number = WARM_TOKEN_TTL_MS,
): WarmMinter {
	let warm: { p: Promise<string>; at: number } | null = null;
	const m: WarmMinter = {
		mint: () => {
			if (!warm || now() - warm.at > ttlMs) {
				const p = mint().catch((e: unknown) => {
					warm = null;
					throw e;
				});
				warm = { p, at: now() };
			}
			return warm.p;
		},
		refresh: (ready) => {
			warm = null;
			if (ready) m.mint().catch(() => {});
		},
	};
	return m;
}

const warmTokens = createWarmMinter(mintFreshToken);

// Browsers create an AudioContext suspended unless a user gesture has happened first (autoplay policy).
let sharedCtx: AudioContext | null = null;
let workletModule: Promise<void> | null = null;

function ensureAudioGraph(): { ctx: AudioContext; module: Promise<void> } {
	if (!sharedCtx) {
		const created = createAudioContext(16000);
		if (!created) throw new Error("Microphone capture is not supported in this browser");
		sharedCtx = created;
	}
	if (!workletModule) {
		workletModule = sharedCtx.audioWorklet.addModule("/worklets/pcm-capture.js").catch((error: unknown) => {
			workletModule = null;
			throw error;
		});
	}
	return { ctx: sharedCtx, module: workletModule };
}

function rmsToMeter(rms: number): number {
	if (rms <= 0) return 0;
	const db = 20 * Math.log10(rms);
	const t = (db - METER_FLOOR_DB) / (METER_CEILING_DB - METER_FLOOR_DB);
	return Math.max(0, Math.min(1, t));
}

let questionTarget: ((text: string) => void) | null = null;

let dictationFinisher: (() => Promise<void>) | null = null;

export function joinDictation(current: string, final: string): string {
	return current ? current.replace(/\s+$/, "") + " " + final : final;
}

export function useDictationTarget(append: (text: string) => void, claimed: boolean) {
	useEffect(() => {
		if (!claimed) return;
		questionTarget = append;
		return () => {
			if (questionTarget === append) questionTarget = null;
		};
	}, [append, claimed]);
}

type DictationPhase = "idle" | "connecting" | "recording" | "stopping";

type Dictation = {
	phase: DictationPhase;
	error: string | null;
	preview: string;
	engine: VoiceSttEngine | null;
	levelRef: { current: number };
	heardRef: { current: number };
	activityRef: { current: number };
	active: boolean;
	start: () => Promise<void>;
	toggle: () => void;
	stop: () => void;
	finish: () => Promise<void>;
	cancel: () => void;
	needsSetup: boolean;
};

export function useDictation({
	append,
	shortcuts = true,
}: {
	append: (text: string) => void;
	shortcuts?: boolean;
}): Dictation {
	const { catalog } = useModelCatalog();
	const { open: openSettings } = useSettingsDialog();
	const preferredEngine = useVoiceSttEngine();
	const micLang = useVoiceMicLanguage();
	const availableEngines: readonly VoiceSttEngine[] = catalog
		? (catalog.sttEngines ?? (catalog.dictationReady ? ["deepgram"] : []))
		: [];
	const resolvedEngine = catalog ? resolveDictationEngine(preferredEngine, availableEngines) : null;
	const deepgramReady = availableEngines.includes("deepgram");
	const deepgramReadyRef = useRef(deepgramReady);
	deepgramReadyRef.current = deepgramReady;
	const resolvedEngineRef = useRef<VoiceSttEngine | null>(resolvedEngine);
	resolvedEngineRef.current = resolvedEngine;
	const micLangRef = useRef(micLang);
	micLangRef.current = micLang;
	const [phase, setPhase] = useState<DictationPhase>("idle");
	const phaseRef = useRef<DictationPhase>("idle");
	phaseRef.current = phase;
	const [error, setError] = useState<string | null>(null);
	const [preview, setPreview] = useState("");
	const levelRef = useRef(0);
	const heardRef = useRef(0);
	const activityRef = useRef(0);
	const mountedRef = useRef(true);
	const activeLang = useActiveLanguage();
	const langCodeRef = useRef(activeLang?.code ?? "sk");
	langCodeRef.current = activeLang?.code ?? "sk";
	const appendRef = useRef(append);
	appendRef.current = append;

	const wsRef = useRef<WebSocket | null>(null);
	const activeEngineRef = useRef<VoiceSttEngine | null>(null);
	const activeLangParamRef = useRef<string>("sk");
	const pcmFramesRef = useRef<Int16Array[]>([]);
	const batchAbortRef = useRef<AbortController | null>(null);
	const streamRef = useRef<MediaStream | null>(null);
	const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
	const workletRef = useRef<AudioWorkletNode | null>(null);
	const pendingRef = useRef<ArrayBuffer[]>([]);
	const sentBytesRef = useRef(0);
	const genRef = useRef(0);
	const safetyRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const reconnectsRef = useRef(0);
	const bufferRef = useRef<string[]>([]);
	const waitersRef = useRef<Array<() => void>>([]);

	const flush = useCallback(() => {
		if (bufferRef.current.length === 0) return;
		const text = bufferRef.current.join(" ");
		bufferRef.current = [];
		(questionTarget ?? appendRef.current)(text);
	}, []);

	const cleanup = useCallback(() => {
		genRef.current++;
		levelRef.current = 0;
		if (sentBytesRef.current > 0) {
			const bytesPerSecond = (sharedCtx?.sampleRate ?? DG_DEFAULT_SAMPLE_RATE) * 2;
			reportVoiceUsage({
				service: "deepgram",
				feature: "dictation",
				model: "nova-3",
				seconds: sentBytesRef.current / bytesPerSecond,
				streaming: true,
				topic: bufferRef.current.join(" "),
			});
			sentBytesRef.current = 0;
		}
		setDictationActive(false);
		flush();
		if (safetyRef.current) {
			clearTimeout(safetyRef.current);
			safetyRef.current = null;
		}
		pendingRef.current = [];
		pcmFramesRef.current = [];
		batchAbortRef.current?.abort();
		batchAbortRef.current = null;
		activeEngineRef.current = null;
		for (const track of streamRef.current?.getTracks() ?? []) track.stop();
		streamRef.current = null;
		sourceRef.current?.disconnect();
		sourceRef.current = null;
		workletRef.current?.disconnect();
		workletRef.current = null;
		const ws = wsRef.current;
		wsRef.current = null;
		if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
			try {
				ws.close();
			} catch {}
		}
		phaseRef.current = "idle";
		if (mountedRef.current) {
			setPhase("idle");
			setPreview("");
		}
		for (const waiter of waitersRef.current.splice(0)) waiter();
		warmTokens.refresh(deepgramReadyRef.current);
	}, [flush]);

	const openSocket = useCallback(
		(gen: number, token: string) => {
			// Deepgram authenticates JWTs through the "bearer" WebSocket subprotocol; "token" is for raw API keys only.
			const ws = new WebSocket(
				deepgramUrl(activeLangParamRef.current, sharedCtx?.sampleRate ?? DG_DEFAULT_SAMPLE_RATE),
				["bearer", token],
			);
			wsRef.current = ws;

			ws.addEventListener("open", () => {
				if (gen !== genRef.current) return;
				// Deepgram accepts faster-than-realtime sends.
				for (const frame of pendingRef.current) {
					ws.send(frame);
					sentBytesRef.current += frame.byteLength;
				}
				pendingRef.current = [];
				phaseRef.current = "recording";
				if (mountedRef.current) setPhase("recording");
			});
			ws.addEventListener("message", (ev) => {
				if (gen !== genRef.current) return;
				let msg: any;
				try {
					msg = JSON.parse(ev.data as string);
				} catch {
					return;
				}
				if (msg.type === "Results") {
					const text: string | undefined = msg.channel?.alternatives?.[0]?.transcript?.trim();
					if (text) {
						activityRef.current = Date.now();
						if (msg.is_final) {
							bufferRef.current.push(text);
							heardRef.current = Date.now();
							if (mountedRef.current) setPreview(bufferRef.current.join(" "));
						} else if (mountedRef.current) {
							setPreview([...bufferRef.current, text].join(" "));
						}
					}
				}
			});
			ws.addEventListener("close", (ev) => {
				if (gen !== genRef.current) return;
				if (ev.code === 1000) {
					cleanup();
					return;
				}
				if (reconnectsRef.current < 1) {
					reconnectsRef.current++;
					mintFreshToken()
						.then((t) => {
							if (gen === genRef.current) openSocket(gen, t);
						})
						.catch(() => {
							if (gen === genRef.current) {
								setError("Lost the Deepgram connection. Try again");
								cleanup();
							}
						});
				} else {
					setError(`Lost the Deepgram connection (${ev.code}). Try again`);
					cleanup();
				}
			});
		},
		[cleanup],
	);

	const start = useCallback(async () => {
		if (phaseRef.current !== "idle") return;
		const engine = resolvedEngineRef.current;
		if (!engine) {
			setError(missingEngineMessage(preferredEngine));
			return;
		}
		const langParam = sttLanguageFor(micLangRef.current, langCodeRef.current, engine);
		activeEngineRef.current = engine;
		activeLangParamRef.current = langParam;
		setDictationActive(true);
		setError(null);
		setPreview("");
		phaseRef.current = "connecting";
		setPhase("connecting");
		reconnectsRef.current = 0;
		bufferRef.current = [];
		pendingRef.current = [];
		pcmFramesRef.current = [];
		heardRef.current = 0;
		activityRef.current = 0;
		const gen = ++genRef.current;

		// WebKit requires AudioContext creation and resume inside the synchronous tap gesture,
		// before awaiting getUserMedia. 127.0.0.1 is a secure context, so getUserMedia works without TLS.
		let audioGraph: { ctx: AudioContext; module: Promise<void> };
		try {
			audioGraph = ensureAudioGraph();
			if (audioGraph.ctx.state === "suspended") void audioGraph.ctx.resume().catch(() => {});
		} catch (error) {
			setError(error instanceof Error ? error.message : "Microphone unavailable");
			cleanup();
			return;
		}
		const tokenPromise = engine === "deepgram" ? warmTokens.mint() : null;
		tokenPromise?.catch(() => {});
		const micPromise = navigator.mediaDevices.getUserMedia({
			audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
		});
		let stream: MediaStream;
		try {
			stream = await micPromise;
			if (gen !== genRef.current) {
				for (const track of stream.getTracks()) track.stop();
				return;
			}
			streamRef.current = stream;

			const { ctx, module } = audioGraph;
			await module;
			if (ctx.state === "suspended") await ctx.resume();
			if (gen !== genRef.current) return;

			const worklet = new AudioWorkletNode(ctx, "pcm-capture");
			workletRef.current = worklet;
			worklet.port.onmessage = (e) => {
				const msg = e.data as { type: string; rms?: number; buffer?: ArrayBuffer };
				if (msg.type === "level") {
					const rms = msg.rms ?? 0;
					levelRef.current = rms;
					if (engine !== "deepgram" && rms > SPEAKING_RMS) {
						const now = Date.now();
						heardRef.current = now;
						activityRef.current = now;
					}
				} else if (msg.type === "audio" && msg.buffer) {
					if (engine === "deepgram") {
						const ws = wsRef.current;
						if (ws && ws.readyState === WebSocket.OPEN) {
							ws.send(msg.buffer);
							sentBytesRef.current += msg.buffer.byteLength;
						} else {
							pendingRef.current.push(msg.buffer);
							if (pendingRef.current.length > 256) pendingRef.current.shift();
						}
					} else {
						pcmFramesRef.current.push(new Int16Array(msg.buffer));
						if (pcmFramesRef.current.length > MAX_BATCH_FRAMES) pcmFramesRef.current.shift();
					}
				}
			};
			const source = ctx.createMediaStreamSource(stream);
			sourceRef.current = source;
			source.connect(worklet);
			// An unconnected Web Audio worklet node is never clocked.
			worklet.connect(ctx.destination);
		} catch (e) {
			if (gen !== genRef.current) return;
			const msg =
				e instanceof DOMException && (e.name === "NotAllowedError" || e.name === "SecurityError")
					? "Microphone blocked. Allow it, then try again"
					: e instanceof Error
						? e.message
						: "Microphone unavailable";
			setError(msg);
			cleanup();
			return;
		}
		if (gen !== genRef.current) return;
		if (engine !== "deepgram") {
			phaseRef.current = "recording";
			if (mountedRef.current) setPhase("recording");
			return;
		}
		let token: string;
		try {
			token = await tokenPromise!;
		} catch (e) {
			if (gen !== genRef.current) return;
			setError(e instanceof Error ? e.message : "token unavailable");
			cleanup();
			return;
		}
		if (gen !== genRef.current) return;
		openSocket(gen, token);
	}, [openSocket, cleanup, preferredEngine]);

	const stop = useCallback(() => {
		const gen = genRef.current;
		if (phaseRef.current !== "recording" && phaseRef.current !== "connecting") return;
		const engine = activeEngineRef.current;
		const langParam = activeLangParamRef.current;
		const frames = pcmFramesRef.current.slice();
		pcmFramesRef.current = [];
		phaseRef.current = "stopping";
		setPhase("stopping");

		for (const track of streamRef.current?.getTracks() ?? []) track.stop();
		streamRef.current = null;
		sourceRef.current?.disconnect();
		sourceRef.current = null;
		workletRef.current?.disconnect();
		workletRef.current = null;

		if (engine && engine !== "deepgram") {
			if (frames.length === 0) {
				cleanup();
				return;
			}
			const controller = new AbortController();
			batchAbortRef.current = controller;
			const wav = encodeWav(frames, sharedCtx?.sampleRate ?? DG_DEFAULT_SAMPLE_RATE);
			const form = new FormData();
			form.set("audio", wav, "line.wav");
			form.set("lang", langParam);
			form.set("engine", engine);
			form.set("feature", "dictation");
			void fetch("/api/stt", { method: "POST", body: form, signal: controller.signal })
				.then(async (response) => {
					if (gen !== genRef.current) return;
					const data = (await response.json().catch(() => ({}))) as { text?: string; message?: string };
					if (!response.ok) {
						setError(data.message ?? `Transcription failed (${response.status})`);
						cleanup();
						return;
					}
					const text = (data.text ?? "").trim();
					if (text) bufferRef.current.push(text);
					cleanup();
				})
				.catch((failure: unknown) => {
					if (gen !== genRef.current || controller.signal.aborted) return;
					setError(failure instanceof Error ? failure.message : "Transcription failed");
					cleanup();
				});
			return;
		}

		const ws = wsRef.current;
		if (ws && ws.readyState === WebSocket.OPEN) {
			try {
				ws.send(JSON.stringify({ type: "CloseStream" }));
			} catch {
				cleanup();
				return;
			}
			// Deepgram flushes the remaining final results, then closes the socket after a CloseStream message.
			safetyRef.current = setTimeout(() => {
				if (gen === genRef.current) cleanup();
			}, 3000);
		} else {
			cleanup();
		}
	}, [cleanup]);

	const cancel = useCallback(() => {
		if (phase === "idle") return;
		bufferRef.current = [];
		cleanup();
	}, [phase, cleanup]);

	const finish = useCallback((): Promise<void> => {
		return new Promise((resolve) => {
			if (phase === "idle") {
				resolve();
				return;
			}
			waitersRef.current.push(resolve);
			if (phase === "recording" || phase === "connecting") stop();
		});
	}, [phase, stop]);

	useEffect(() => {
		if (!shortcuts) return;
		dictationFinisher = finish;
		return () => {
			if (dictationFinisher === finish) dictationFinisher = null;
		};
	}, [finish, shortcuts]);

	const cleanupRef = useRef(cleanup);
	cleanupRef.current = cleanup;
	useEffect(() => {
		mountedRef.current = true;
		return () => {
			mountedRef.current = false;
			if (phaseRef.current !== "idle") {
				bufferRef.current = [];
				cleanupRef.current();
			}
		};
	}, []);

	const needsSetup = (catalog !== undefined && resolvedEngine === null) || error === DICTATION_KEYLESS;
	const toggle = useCallback(() => {
		if (phase === "idle" && needsSetup) {
			setError(null);
			openSettings("keys", ENGINE_KEY_ID[preferredEngine]);
		} else if (phase === "idle") void start();
		else if (phase === "recording" || phase === "connecting") stop();
	}, [phase, needsSetup, openSettings, preferredEngine, start, stop]);

	useEffect(() => {
		if (deepgramReady && (preferredEngine === "auto" || preferredEngine === "deepgram")) {
			void warmTokens.mint().catch(() => {});
		} else {
			warmTokens.refresh(false);
		}
	}, [deepgramReady, preferredEngine]);
	useEffect(() => {
		if (!shortcuts) return;
		window.addEventListener("lanna:kbd-toggle-dictation", toggle);
		return () => window.removeEventListener("lanna:kbd-toggle-dictation", toggle);
	}, [toggle, shortcuts]);
	useEffect(() => {
		if (!shortcuts) return;
		window.addEventListener("lanna:kbd-cancel-dictation", cancel);
		return () => window.removeEventListener("lanna:kbd-cancel-dictation", cancel);
	}, [cancel, shortcuts]);

	return {
		phase,
		error,
		preview,
		engine: resolvedEngine,
		levelRef,
		heardRef,
		activityRef,
		active: phase !== "idle",
		start,
		toggle,
		stop,
		finish,
		cancel,
		needsSetup,
	};
}

export function DictationBar({
	dictation,
	compact = false,
	compactOnMobile = false,
}: {
	dictation: Dictation;
	compact?: boolean;
	compactOnMobile?: boolean;
}) {
	const { phase, error, levelRef, toggle, active, needsSetup } = dictation;
	const label = needsSetup ? "Set up dictation" : (error ?? "Dictate");
	const [levels, setLevels] = useState<number[]>(() => new Array(METER_CELLS).fill(0));
	const [cellCount, setCellCount] = useState(METER_CELLS);
	const meterRef = useRef<HTMLDivElement | null>(null);

	useEffect(() => {
		if (!active) return;
		setLevels(new Array(METER_CELLS).fill(0));
		const id = setInterval(() => {
			setLevels((ring) => {
				const next = ring.slice(1);
				next.push(rmsToMeter(levelRef.current));
				return next;
			});
		}, METER_TICK_MS);
		return () => clearInterval(id);
	}, [active, levelRef]);

	useEffect(() => {
		if (!active) return;
		const el = meterRef.current;
		if (!el) return;
		const fit = () => {
			const w = el.clientWidth;
			setCellCount(Math.max(8, Math.min(METER_CELLS, Math.floor(w / 4))));
		};
		fit();
		const ro = new ResizeObserver(fit);
		ro.observe(el);
		return () => ro.disconnect();
	}, [active]);

	if (!active) {
		return (
			<Hint label={needsSetup ? DICTATION_KEYLESS : label} action={error ? undefined : "toggle-dictation"} side="top">
				<button
					type="button"
					onClick={toggle}
					aria-label={needsSetup ? label : error ? `Dictation failed: ${error}` : "Start dictation"}
					data-testid="dictation-toggle"
					className={
						compact
							? "q-hit flex size-8 shrink-0 items-center justify-center rounded-full text-ink-3 transition-colors hover:bg-well hover:text-foreground"
							: compactOnMobile
								? "q-hit flex h-7 w-auto shrink-0 items-center justify-center gap-1.5 rounded-md border border-border/50 bg-card px-2.5 text-xs text-muted-foreground shadow-raise transition-colors hover:border-border hover:text-foreground sm:px-3"
								: "q-hit flex h-7 w-auto items-center justify-center gap-1.5 rounded-md border border-border/50 bg-card px-3 text-xs text-muted-foreground shadow-raise transition-colors hover:border-border hover:text-foreground"
					}
				>
					<MicIcon className={compact ? "size-4" : "size-3.5"} />
					{(!compact || error) && (
						<span
							className={
								compactOnMobile && !error
									? "cap-center max-w-full overflow-x-clip text-ellipsis whitespace-nowrap max-sm:hidden"
									: "cap-center max-w-full overflow-x-clip text-ellipsis whitespace-nowrap"
							}
						>
							{label}
						</span>
					)}
				</button>
			</Hint>
		);
	}

	return (
		<div className="flex w-full min-w-0 items-center gap-2" data-testid="dictation-bar">
			<Hint label="Stop dictation (Esc)" side="top">
				<button
					type="button"
					onClick={toggle}
					disabled={phase === "stopping"}
					aria-label="Stop dictation"
					data-testid="dictation-toggle"
					className="flex h-7 shrink-0 items-center gap-1.5 rounded-md bg-destructive/10 px-2 text-xs font-medium text-destructive transition-colors hover:bg-destructive/20"
				>
					{phase === "stopping" ? <Loader2Icon className="size-3.5 animate-spin" /> : <MicIcon className="size-3.5" />}
					<CapLabel>Stop</CapLabel>
				</button>
			</Hint>
			<span className="size-1.5 shrink-0 animate-pulse rounded-full bg-destructive" aria-hidden />
			<div ref={meterRef} className="flex h-4 min-w-0 flex-1 items-center gap-[2px]" data-testid="dictation-meter">
				{levels.slice(-cellCount).map((v, i) => (
					<span
						key={i}
						className="min-w-0 flex-1 rounded-full bg-foreground/40"
						style={{ height: `${2 + Math.round(v * 14)}px` }}
					/>
				))}
			</div>
		</div>
	);
}
