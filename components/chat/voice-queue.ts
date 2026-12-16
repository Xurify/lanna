"use client";

import { useEffect, useSyncExternalStore } from "react";
import { prefetchSpeech, speak, useActiveLanguage } from "@/components/speech";
import { registerSpeechStopper, stopSpeaking } from "@/components/speech-control";
import { TUTOR_VOICE, voiceLanguage, type LanguageInfo, type VoicePiece } from "@/src/core";

const queue: VoicePiece[] = [];
const listeners = new Set<() => void>();
let speaking = false;
let ownCall = false;
let generation = 0;
let target: LanguageInfo | null = null;
let drained: (() => void) | null = null;

registerSpeechStopper(() => {
	if (!ownCall) clearQueue();
});

function notify(): void {
	for (const listener of listeners) listener();
}

function languageOf(piece: VoicePiece): LanguageInfo | undefined {
	if (piece.lang === "tutor") return TUTOR_VOICE;
	if (piece.lang === "target") return target ?? undefined;
	return voiceLanguage(piece.lang);
}

function warm(piece: VoicePiece | undefined): void {
	if (!piece) return;
	const lang = languageOf(piece);
	if (lang) prefetchSpeech(piece.text, lang.code);
}

async function pump(): Promise<void> {
	if (speaking) return;
	speaking = true;
	notify();
	const mine = generation;
	while (queue.length > 0 && mine === generation) {
		const piece = queue.shift()!;
		warm(queue[0]);
		ownCall = true;
		const done = speak(piece.text, languageOf(piece));
		ownCall = false;
		await done;
	}
	if (mine !== generation) return;
	speaking = false;
	notify();
	const onDrained = drained;
	drained = null;
	onDrained?.();
}

export function setVoiceTarget(language: LanguageInfo | null): void {
	target = language;
}

export function queueVoiceReply(pieces: readonly VoicePiece[]): void {
	if (pieces.length === 0) return;
	queue.push(...pieces);
	warm(queue[0]);
	void pump();
}

export function whenVoiceReplyDone(run: () => void): void {
	if (!speaking && queue.length === 0) {
		run();
		return;
	}
	drained = run;
}

function clearQueue(): void {
	generation += 1;
	queue.length = 0;
	drained = null;
	if (!speaking) return;
	speaking = false;
	notify();
}

export function stopVoiceReply(): void {
	const wasSpeaking = speaking;
	clearQueue();
	if (!wasSpeaking) return;
	ownCall = true;
	stopSpeaking();
	ownCall = false;
}

export function isVoiceReplySpeaking(): boolean {
	return speaking;
}

export function useVoiceReplySpeaking(): boolean {
	return useSyncExternalStore(
		(listener) => {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		() => speaking,
		() => false,
	);
}

export function useVoiceTarget(): void {
	const language = useActiveLanguage();
	useEffect(() => setVoiceTarget(language), [language]);
}
