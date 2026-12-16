"use client";

import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { setSoundOn } from "@/components/lesson/sound";
import { unlockSpeechAudio } from "@/components/speech";
import { answerMove, latestReply, SPEAKING_RMS, voicePieces, type LannaViewMessage } from "@/src/core";
import type { ChatDictation } from "@/components/chat/use-chat-dictation";
import { useLatest } from "@/components/chat/use-latest";
import {
	queueVoiceReply,
	stopVoiceReply,
	useVoiceReplySpeaking,
	useVoiceTarget,
	whenVoiceReplyDone,
} from "@/components/chat/voice-queue";

const KEY = "lanna-voice-mode";
const listeners = new Set<() => void>();
const ANSWER_TICK_MS = 150;

function readVoiceMode(): boolean {
	try {
		return localStorage.getItem(KEY) === "1";
	} catch {
		return false;
	}
}

export function setVoiceMode(on: boolean): void {
	try {
		localStorage.setItem(KEY, on ? "1" : "0");
	} catch {}
	if (on) {
		setSoundOn(true);
		unlockSpeechAudio();
	} else {
		stopVoiceReply();
	}
	for (const listener of listeners) listener();
}

export function useVoiceModeSetting(): boolean {
	return useSyncExternalStore(
		(listener) => {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		readVoiceMode,
		() => false,
	);
}

interface ReplyTurn {
	armedAsked: number;
	armedText: string;
	asked: number | null;
	spoken: number;
	done: boolean;
}

interface VoiceModeInput {
	messages: LannaViewMessage[];
	busy: boolean;
	dictation: ChatDictation;
	canAnswer: boolean;
	sendAnswer: () => void;
}

export function useVoiceMode({ messages, busy, dictation, canAnswer, sendAnswer }: VoiceModeInput) {
	const on = useVoiceModeSetting();
	const speaking = useVoiceReplySpeaking();
	useVoiceTarget();
	const reply = useMemo(() => latestReply(messages), [messages]);
	const turnRef = useRef<ReplyTurn | null>(null);
	const wasBusyRef = useRef(false);
	const answeringRef = useRef(false);
	const latest = useLatest({ on, dictation, canAnswer, sendAnswer, reply });

	useEffect(() => () => stopVoiceReply(), []);

	useEffect(() => {
		const started = busy && !wasBusyRef.current;
		wasBusyRef.current = busy;
		if (!on || !started) return;
		stopVoiceReply();
		const { asked, text } = latest.current.reply;
		turnRef.current = { armedAsked: asked, armedText: text, asked: null, spoken: 0, done: false };
	}, [busy, on, latest]);

	useEffect(() => {
		if (!on) {
			turnRef.current = null;
			return;
		}
		const turn = turnRef.current;
		if (!turn || turn.done) return;
		if (turn.asked === null) {
			if (reply.asked === turn.armedAsked && reply.text === turn.armedText) return;
			turn.asked = reply.asked;
		}
		if (reply.asked !== turn.asked) return;
		const final = !busy;
		const pieces = voicePieces(reply.text, final);
		if (pieces.length > turn.spoken) {
			queueVoiceReply(pieces.slice(turn.spoken));
			turn.spoken = pieces.length;
		}
		if (!final) return;
		turn.done = true;
		whenVoiceReplyDone(() => {
			const now = latest.current;
			if (!now.on || !now.canAnswer || now.dictation.active || now.dictation.needsSetup) return;
			answeringRef.current = true;
			void now.dictation.start();
		});
	}, [on, reply, busy, latest]);

	useEffect(() => {
		if (dictation.active && speaking) stopVoiceReply();
	}, [dictation.active, speaking]);

	useEffect(() => {
		if (!dictation.active) {
			answeringRef.current = false;
			return;
		}
		if (!answeringRef.current) return;
		const openedAt = Date.now();
		let loudAt = 0;
		const timer = setInterval(() => {
			const now = Date.now();
			const { levelRef, heardRef } = latest.current.dictation;
			if (levelRef.current > SPEAKING_RMS) loudAt = now;
			const move = answerMove({ now, openedAt, heardAt: heardRef.current, loudAt });
			if (move === "wait") return;
			clearInterval(timer);
			answeringRef.current = false;
			if (move === "send") latest.current.sendAnswer();
			else latest.current.dictation.cancel();
		}, ANSWER_TICK_MS);
		return () => clearInterval(timer);
	}, [dictation.active, latest]);

	return { on, speaking };
}

export type VoiceMode = ReturnType<typeof useVoiceMode>;
