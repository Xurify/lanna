"use client";

import { useEffect, useSyncExternalStore } from "react";
import { soundOn } from "@/components/lesson/sound";
import { prefetchSpeech, speak, useActiveLanguage } from "@/components/speech";
import { registerSpeechStopper, stopSpeaking } from "@/components/speech-control";
import {
	getVoiceEdgeSpeaker,
	getVoiceElevenLabsSpeaker,
	getVoiceSlowTarget,
	getVoiceTtsEngine,
} from "@/components/chat/voice-setting";
import { TUTOR_VOICE, voiceLanguage, type LanguageInfo, type VoicePiece } from "@/src/core";

export interface VoiceQueueSnapshot {
	speaking: boolean;
	paused: boolean;
	currentPiece: VoicePiece | null;
	hasPausedReply: boolean;
}

const SERVER_SNAPSHOT: VoiceQueueSnapshot = {
	speaking: false,
	paused: false,
	currentPiece: null,
	hasPausedReply: false,
};

const queue: VoicePiece[] = [];
const pausedPieces: VoicePiece[] = [];
const listeners = new Set<() => void>();
let speaking = false;
let paused = false;
let currentPiece: VoicePiece | null = null;
let ownCall = false;
let generation = 0;
let target: LanguageInfo | null = null;
let drained: (() => void) | null = null;
let pausedDrained: (() => void) | null = null;
let snapshot: VoiceQueueSnapshot = SERVER_SNAPSHOT;

registerSpeechStopper(
	() => {
		if (!ownCall && !paused) clearActiveQueue();
	},
	() => speaking && !paused,
);

function notify(): void {
	snapshot = {
		speaking,
		paused,
		currentPiece,
		hasPausedReply: pausedPieces.length > 0,
	};
	for (const listener of listeners) listener();
}

function languageOf(piece: VoicePiece): LanguageInfo | undefined {
	if (piece.lang === "tutor") return TUTOR_VOICE;
	if (piece.lang === "target") return target ?? undefined;
	return voiceLanguage(piece.lang);
}

function speechOptionsFor(piece: VoicePiece): { slow?: boolean; voice?: string; quick: true } {
	const slow = piece.lang !== "tutor" && getVoiceSlowTarget();
	let voice: string | undefined;
	if (piece.lang === "tutor") {
		const engine = getVoiceTtsEngine();
		const selected =
			engine === "edge"
				? getVoiceEdgeSpeaker()
				: engine === "elevenlabs"
					? getVoiceElevenLabsSpeaker()
					: getVoiceElevenLabsSpeaker() || getVoiceEdgeSpeaker();
		if (selected) voice = selected;
	}
	return {
		...(slow ? { slow: true } : {}),
		...(voice ? { voice } : {}),
		quick: true,
	};
}

function warm(piece: VoicePiece | undefined): void {
	if (!piece) return;
	const language = languageOf(piece);
	if (language) prefetchSpeech(piece.text, language.code, speechOptionsFor(piece));
}

async function pump(): Promise<void> {
	if (speaking || paused) return;
	if (!soundOn()) {
		clearActiveQueue();
		return;
	}
	speaking = true;
	const mine = generation;
	while (queue.length > 0 && mine === generation && !paused) {
		if (!soundOn()) {
			clearActiveQueue();
			return;
		}
		const piece = queue.shift()!;
		currentPiece = piece;
		notify();
		warm(queue[0]);
		warm(queue[1]);
		ownCall = true;
		const done = speak(piece.text, languageOf(piece), speechOptionsFor(piece));
		ownCall = false;
		await done;
	}
	if (mine !== generation || paused) return;
	speaking = false;
	currentPiece = null;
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
	if (paused) {
		pausedPieces.push(...pieces);
		notify();
		return;
	}
	queue.push(...pieces);
	warm(queue[0]);
	warm(queue[1]);
	void pump();
}

export function replayVoicePiece(piece: VoicePiece): void {
	if (paused) return;
	stopVoiceReply();
	queue.push(piece);
	warm(piece);
	void pump();
}

export function whenVoiceReplyDone(run: () => void): void {
	if (paused) {
		pausedDrained = run;
		return;
	}
	if (!speaking && queue.length === 0) {
		run();
		return;
	}
	drained = run;
}

export function pauseVoiceReply(): void {
	if (paused) return;
	paused = true;
	const wasSpeaking = speaking;
	generation += 1;
	const remaining: VoicePiece[] = [];
	if (currentPiece) remaining.push(currentPiece);
	if (queue.length > 0) remaining.push(...queue.splice(0));
	if (remaining.length > 0) pausedPieces.unshift(...remaining);
	if (drained) {
		pausedDrained = drained;
		drained = null;
	}
	speaking = false;
	currentPiece = null;
	notify();
	if (wasSpeaking) {
		ownCall = true;
		stopSpeaking();
		ownCall = false;
	}
}

export function resumeVoiceReply(): boolean {
	if (!paused) return false;
	paused = false;
	const resumed = pausedPieces.splice(0);
	const onDrained = pausedDrained;
	pausedDrained = null;
	if (resumed.length > 0) {
		queue.push(...resumed);
		drained = onDrained;
		warm(queue[0]);
		warm(queue[1]);
		notify();
		void pump();
		return true;
	}
	notify();
	return false;
}

function clearActiveQueue(): void {
	generation += 1;
	queue.length = 0;
	drained = null;
	const changed = speaking || currentPiece !== null;
	speaking = false;
	currentPiece = null;
	if (changed) notify();
}

export function stopVoiceReply(): void {
	const wasSpeaking = speaking;
	generation += 1;
	queue.length = 0;
	pausedPieces.length = 0;
	drained = null;
	pausedDrained = null;
	const changed = speaking || currentPiece !== null || snapshot.hasPausedReply;
	speaking = false;
	currentPiece = null;
	if (changed) notify();
	if (!wasSpeaking) return;
	ownCall = true;
	stopSpeaking();
	ownCall = false;
}

export function isVoiceReplySpeaking(): boolean {
	return speaking;
}

export function useVoiceQueueSnapshot(): VoiceQueueSnapshot {
	return useSyncExternalStore(
		(listener) => {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		() => snapshot,
		() => SERVER_SNAPSHOT,
	);
}

export function useVoiceReplySpeaking(): boolean {
	return useVoiceQueueSnapshot().speaking;
}

export function useVoiceTarget(): void {
	const language = useActiveLanguage();
	useEffect(() => setVoiceTarget(language), [language]);
}
