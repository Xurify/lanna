"use client";

import { useEffect, useEffectEvent, useRef, useState, type RefObject } from "react";
import { useVoiceMicLanguage, useVoiceSttEngine } from "@/components/chat/voice-setting";
import { setDictationActive } from "@/components/dictation-active";
import { useModelCatalog } from "@/components/model-catalog-hook";
import { useSettingsDialog } from "@/components/settings/settings-context";
import { Recorder, transcribeClip } from "@/components/speak/recorder";
import { useActiveLanguage } from "@/components/speech";
import { resolveDictationEngine, sttLanguageFor, type VoiceSttEngineChoice } from "@/src/core";

// The server takes up to 10 MB; a minute of 16 kHz sound is just under 2 MB.
const LONGEST_MS = 5 * 60_000;

const KEY_FOR: Record<VoiceSttEngineChoice, string> = {
	auto: "DEEPGRAM_API_KEY",
	deepgram: "DEEPGRAM_API_KEY",
	elevenlabs: "ELEVENLABS_API_KEY",
	groq: "GROQ_API_KEY",
};

type Phase = "idle" | "starting" | "recording" | "writing";

export interface Dictation {
	phase: Phase;
	active: boolean;
	needsKey: boolean;
	problem: string | null;
	level: RefObject<number>;
	toggle: () => void;
	finish: () => Promise<boolean>;
	cancel: () => void;
	forgetProblem: () => void;
}

export function joinDictation(written: string, spoken: string): string {
	return written ? `${written.trimEnd()} ${spoken}` : spoken;
}

function whatWentWrong(error: unknown): string {
	const name = error instanceof DOMException ? error.name : "";
	if (name === "NotAllowedError" || name === "SecurityError")
		return "The microphone is blocked. Allow it, then try again.";
	if (name === "NotFoundError") return "No microphone was found.";
	return error instanceof Error && error.message ? error.message : "Dictation did not work.";
}

export function useDictation(append: (spoken: string) => void): Dictation {
	const { catalog } = useModelCatalog();
	const settings = useSettingsDialog();
	const preferred = useVoiceSttEngine();
	const micLanguage = useVoiceMicLanguage();
	const studied = useActiveLanguage()?.code ?? "sk";
	const engine = catalog ? resolveDictationEngine(preferred, catalog.sttEngines) : null;
	const needsKey = catalog !== undefined && engine === null;

	const [phase, setPhase] = useState<Phase>("idle");
	const [problem, setProblem] = useState<string | null>(null);
	const [recorder] = useState(() => new Recorder());
	const level = useRef(0);
	const attempt = useRef<AbortController | null>(null);
	const writing = useRef<Promise<boolean> | null>(null);
	const latestAppend = useRef(append);
	latestAppend.current = append;

	const settle = (trouble: string | null = null) => {
		attempt.current = null;
		writing.current = null;
		level.current = 0;
		setDictationActive(false);
		setProblem(trouble);
		setPhase("idle");
	};

	const cancel = () => {
		if (!attempt.current) return;
		attempt.current.abort();
		recorder.cancel();
		settle();
	};

	const writeDown = async ({ signal }: AbortController) => {
		setPhase("writing");
		try {
			const { wav, ms } = await recorder.stop();
			const spoken =
				ms > 0 && engine
					? await transcribeClip(wav, sttLanguageFor(micLanguage, studied, engine), {
							engine,
							feature: "dictation",
							signal,
						})
					: "";
			if (signal.aborted) return false;
			if (spoken) latestAppend.current(spoken);
			settle();
			return true;
		} catch (error) {
			if (!signal.aborted) settle(whatWentWrong(error));
			return false;
		}
	};

	const finish = () => {
		if (!attempt.current) return Promise.resolve(true);
		return (writing.current ??= writeDown(attempt.current));
	};

	const start = async () => {
		const controller = new AbortController();
		attempt.current = controller;
		setDictationActive(true);
		setProblem(null);
		setPhase("starting");
		try {
			await recorder.start({
				onLevel: (loudness) => {
					level.current = loudness;
				},
				maxMs: LONGEST_MS,
				onAutoStop: () => void finish(),
			});
			if (attempt.current === controller && !writing.current) setPhase("recording");
		} catch (error) {
			if (!controller.signal.aborted) settle(whatWentWrong(error));
		}
	};

	const toggle = () => {
		if (attempt.current) void finish();
		else if (needsKey) settings.open("keys", KEY_FOR[preferred]);
		else if (engine) void start();
	};

	const toggled = useEffectEvent(toggle);
	const cancelled = useEffectEvent(cancel);
	useEffect(() => {
		const onToggle = () => toggled();
		const onCancel = () => cancelled();
		window.addEventListener("lanna:kbd-toggle-dictation", onToggle);
		window.addEventListener("lanna:kbd-cancel-dictation", onCancel);
		return () => {
			window.removeEventListener("lanna:kbd-toggle-dictation", onToggle);
			window.removeEventListener("lanna:kbd-cancel-dictation", onCancel);
			cancelled();
		};
	}, []);

	const forgetProblem = () => setProblem(null);
	return { phase, active: phase !== "idle", needsKey, problem, level, toggle, finish, cancel, forgetProblem };
}
