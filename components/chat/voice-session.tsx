"use client";

import dynamic from "next/dynamic";
import {
	createContext,
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useReducer,
	useRef,
	useState,
	type ReactNode,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import { SessionModel } from "@/components/session-core";
import { isTurnRunning, type SessionKind, type SessionStatus } from "@/components/session/state";
import { useServerEvent } from "@/components/server-events";
import { joinDictation, useDictation } from "@/components/dictation";
import { setSoundOn } from "@/components/lesson/sound";
import { unlockSpeechAudio, useActiveLanguage } from "@/components/speech";
import { usePhraseLoop } from "@/components/words/phrase-loop-context";
import type { ChatDictation } from "@/components/chat/use-chat-dictation";
import { useLatest } from "@/components/chat/use-latest";
import { captureScreenContext, voicePageLabel } from "@/components/chat/screen-context";
import {
	setVoiceMicLanguage,
	setVoiceMode,
	setVoiceShareScreen,
	setVoiceSlowTarget,
	useVoiceMicLanguage,
	useVoiceModeSetting,
	useVoiceShareScreen,
	useVoiceSlowTarget,
} from "@/components/chat/voice-setting";
import {
	pauseVoiceReply,
	queueVoiceReply,
	replayVoicePiece,
	resumeVoiceReply,
	stopVoiceReply,
	useVoiceQueueSnapshot,
	useVoiceTarget,
	whenVoiceReplyDone,
} from "@/components/chat/voice-queue";
import {
	answerMove,
	isChatRoute,
	latestReply,
	SPEAKING_RMS,
	voiceAudioRouteReason,
	voicePieces,
	type LannaMessage,
	type LannaViewMessage,
	type VoiceMicLanguage,
	type VoicePiece,
	type VoiceTurnContext,
} from "@/src/core";

const VoiceDock = dynamic(() => import("./voice-dock").then((module) => module.VoiceDock));

const BOUND_CHAT_KEY = "lanna-voice-chat";
const ANSWER_TICK_MS = 150;
const MIC_LANG_ORDER: readonly VoiceMicLanguage[] = ["auto", "en", "target"];

export interface BoundVoiceChat {
	id: string;
	title: string;
	kind: SessionKind;
	ephemeral?: boolean;
}

const MAX_DOCK_PHRASES = 3;

function extractTargetPieces(pieces: readonly VoicePiece[]): VoicePiece[] {
	const seen = new Set<string>();
	const unique: VoicePiece[] = [];
	for (const piece of pieces) {
		if (piece.lang === "tutor") continue;
		const key = `${piece.lang}:${piece.text.trim().toLowerCase()}`;
		if (seen.has(key)) continue;
		seen.add(key);
		unique.push(piece);
	}
	return unique.slice(-MAX_DOCK_PHRASES);
}

export interface ActiveChatVoiceBridge {
	chatId: string;
	title: string;
	kind: SessionKind;
	messages: LannaViewMessage[];
	nativeMessages: LannaMessage[];
	busy: boolean;
	error: string | null;
	canAnswer: boolean;
	dictation: ChatDictation;
	sendAnswer: () => void;
}

interface ReplyTurn {
	chatId: string;
	armedAsked: number;
	armedText: string;
	asked: number | null;
	spoken: number;
	done: boolean;
	hadText: boolean;
}

interface BackgroundTurnState {
	chatId: string | null;
	status: SessionStatus;
	messages: LannaViewMessage[];
	error: string | null;
}

const IDLE_BACKGROUND: BackgroundTurnState = {
	chatId: null,
	status: "ready",
	messages: [],
	error: null,
};

function readBoundChat(): BoundVoiceChat | null {
	try {
		const raw = sessionStorage.getItem(BOUND_CHAT_KEY);
		if (!raw) return null;
		const parsed = JSON.parse(raw) as Partial<BoundVoiceChat>;
		if (typeof parsed.id !== "string" || !parsed.id) return null;
		return {
			id: parsed.id,
			title: typeof parsed.title === "string" && parsed.title ? parsed.title : "Lanna Voice",
			kind: parsed.kind === "practice" ? "practice" : "chat",
			...(parsed.ephemeral ? { ephemeral: true } : {}),
		};
	} catch {
		return null;
	}
}

function writeBoundChat(chat: BoundVoiceChat | null): void {
	try {
		if (chat) sessionStorage.setItem(BOUND_CHAT_KEY, JSON.stringify(chat));
		else sessionStorage.removeItem(BOUND_CHAT_KEY);
	} catch {}
}

interface VoiceSessionContextValue {
	on: boolean;
	speaking: boolean;
	paused: boolean;
	pauseReason: string | null;
	boundChat: BoundVoiceChat | null;
	registerActiveChat: (bridge: ActiveChatVoiceBridge | null) => void;
	syncActiveChat: (bridge: ActiveChatVoiceBridge) => void;
}

const VoiceSessionContext = createContext<VoiceSessionContextValue | null>(null);

export function useVoiceSession(): VoiceSessionContextValue | null {
	return useContext(VoiceSessionContext);
}

export function VoiceSessionProvider({ children }: { children: ReactNode }) {
	const on = useVoiceModeSetting();
	const micLanguage = useVoiceMicLanguage();
	const slowTarget = useVoiceSlowTarget();
	const shareScreen = useVoiceShareScreen();
	const activeLanguage = useActiveLanguage();
	const queue = useVoiceQueueSnapshot();
	useVoiceTarget();
	const pathname = usePathname();
	const router = useRouter();
	const phraseLoop = usePhraseLoop();
	const routePauseReason = voiceAudioRouteReason(pathname);
	const pauseReason = routePauseReason ?? (phraseLoop.playing ? "phrase loop" : null);
	const pageLabel = voicePageLabel(pathname);

	const [boundChat, setBoundChatState] = useState<BoundVoiceChat | null>(null);
	const [activeChatId, setActiveChatId] = useState<string | null>(null);
	const [, bumpActive] = useReducer((count: number) => count + 1, 0);
	const activeChatRef = useRef<ActiveChatVoiceBridge | null>(null);
	const lastNativeMessagesRef = useRef<{ chatId: string; messages: LannaMessage[] } | null>(null);

	const [bgState, setBgState] = useState<BackgroundTurnState>(IDLE_BACKGROUND);
	const bgModelRef = useRef<SessionModel | null>(null);
	const [lastReplyPieces, setLastReplyPieces] = useState<VoicePiece[]>([]);
	const [targetPieces, setTargetPieces] = useState<VoicePiece[]>([]);
	const [dockNotice, setDockNotice] = useState<string | null>(null);

	const turnRef = useRef<ReplyTurn | null>(null);
	const wasBusyRef = useRef(false);
	const wasOnRef = useRef(false);
	const answeringRef = useRef<"chat" | "dock" | null>(null);
	const wasListeningBeforePauseRef = useRef(false);
	const dockTextRef = useRef("");
	const dockSendingViaFinishRef = useRef(false);

	const setBoundChat = useCallback((next: BoundVoiceChat | null) => {
		setBoundChatState(next);
		writeBoundChat(next);
	}, []);

	useEffect(() => {
		const saved = readBoundChat();
		if (saved) setBoundChatState(saved);
	}, []);

	const stopBackground = useCallback(() => {
		if (bgModelRef.current) {
			bgModelRef.current.onChange = undefined;
			bgModelRef.current.stop();
			bgModelRef.current = null;
		}
		setBgState(IDLE_BACKGROUND);
	}, []);

	const attachBackgroundModel = useCallback(
		(chatId: string, initialMessages: LannaMessage[]) => {
			stopBackground();
			const model = new SessionModel({ chatId, initialMessages });
			bgModelRef.current = model;
			const publish = () => {
				if (bgModelRef.current !== model) return;
				const state = model.getState();
				lastNativeMessagesRef.current = { chatId, messages: state.nativeMessages };
				setBgState({
					chatId,
					status: state.status,
					messages: state.messages,
					error: state.error?.message ?? null,
				});
			};
			model.onChange = publish;
			publish();
			return model;
		},
		[stopBackground],
	);

	const createVoiceChat = useCallback(
		async (firstPrompt: string): Promise<BoundVoiceChat | null> => {
			const response = await fetch("/api/chats", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					title: firstPrompt.slice(0, 60) || "Lanna Voice",
					kind: "chat",
					ephemeral: true,
				}),
			});
			if (!response.ok) {
				const detail = (await response.json().catch(() => ({}))) as { message?: string };
				setDockNotice(detail.message ?? `Could not start voice session (${response.status}).`);
				return null;
			}
			const created = (await response.json()) as { id: string; title?: string; ephemeral?: boolean };
			const chat: BoundVoiceChat = {
				id: created.id,
				title: created.title || "Lanna Voice",
				kind: "chat",
				ephemeral: created.ephemeral ?? true,
			};
			setBoundChat(chat);
			return chat;
		},
		[setBoundChat],
	);

	const sendFromDock = useCallback(
		async (rawText: string) => {
			const text = rawText.trim();
			if (!text) return;
			setDockNotice(null);
			try {
				let targetChat = latestRef.current.boundChat;
				let initialMessages: LannaMessage[] = [];
				if (targetChat) {
					const response = await fetch(`/api/chats/${encodeURIComponent(targetChat.id)}`, { cache: "no-store" });
					if (response.status === 404) {
						targetChat = null;
						setBoundChat(null);
					} else if (!response.ok) {
						setDockNotice(`Could not reach chat (${response.status}).`);
						return;
					} else {
						const snapshot = (await response.json()) as {
							messages?: LannaMessage[];
							title?: string;
							kind?: SessionKind;
							ephemeral?: boolean;
						};
						if (snapshot.title && snapshot.title !== targetChat.title) {
							targetChat = {
								id: targetChat.id,
								title: snapshot.title,
								kind: snapshot.kind ?? targetChat.kind,
								...(snapshot.ephemeral ? { ephemeral: true } : {}),
							};
							setBoundChat(targetChat);
						}
						initialMessages = Array.isArray(snapshot.messages) ? snapshot.messages : [];
					}
				}
				if (!targetChat) {
					targetChat = await createVoiceChat(text);
					if (!targetChat) return;
				}
				const model = attachBackgroundModel(targetChat.id, initialMessages);
				const beforeReply = latestReply(model.getState().messages);
				stopVoiceReply();
				turnRef.current = {
					chatId: targetChat.id,
					armedAsked: beforeReply.asked,
					armedText: beforeReply.text,
					asked: null,
					spoken: 0,
					done: false,
					hadText: false,
				};
				wasBusyRef.current = true;
				const screen = latestRef.current.shareScreen ? captureScreenContext(latestRef.current.pathname) : undefined;
				const voiceContext: VoiceTurnContext = screen ? { spoken: true, screen } : { spoken: true };
				await model.send({ type: "text", text }, voiceContext);
			} catch (error) {
				setDockNotice(error instanceof Error ? error.message : "Could not send message.");
			}
		},
		[attachBackgroundModel, createVoiceChat, setBoundChat],
	);

	const onActiveChat = Boolean(activeChatId && activeChatRef.current);
	const dockVisible = on && !onActiveChat && !routePauseReason;

	const dockDictation = useDictation({
		append: (spoken) => {
			dockTextRef.current = joinDictation(dockTextRef.current, spoken);
			if (!dockSendingViaFinishRef.current && dockTextRef.current.trim()) {
				const text = dockTextRef.current;
				dockTextRef.current = "";
				answeringRef.current = null;
				void sendFromDock(text);
			}
		},
		shortcuts: dockVisible && !pauseReason && !isChatRoute(pathname),
	});

	const sendDockAnswer = useCallback(() => {
		const dictation = latestRef.current.dockDictation;
		if (!dictation.active) {
			const text = dockTextRef.current;
			dockTextRef.current = "";
			void sendFromDock(text);
			return;
		}
		dockSendingViaFinishRef.current = true;
		void dictation.finish().finally(() => {
			dockSendingViaFinishRef.current = false;
			const text = dockTextRef.current;
			dockTextRef.current = "";
			void sendFromDock(text);
		});
	}, [sendFromDock]);

	const activeChat = onActiveChat ? activeChatRef.current : null;
	const sourceChatId = activeChat ? activeChat.chatId : bgState.chatId;
	const sourceMessages = activeChat ? activeChat.messages : bgState.messages;
	const sourceBusy = activeChat ? activeChat.busy : isTurnRunning(bgState.status);
	const sourceError = activeChat ? activeChat.error : bgState.error;
	const reply = useMemo(() => latestReply(sourceMessages), [sourceMessages]);

	const latestRef = useLatest({
		on,
		pathname,
		pauseReason,
		shareScreen,
		boundChat,
		activeChat,
		dockDictation,
		reply,
		sourceChatId,
		sourceError,
		sendDockAnswer,
	});

	const registerActiveChat = useCallback(
		(bridge: ActiveChatVoiceBridge | null) => {
			const previous = activeChatRef.current;
			const current = latestRef.current;
			activeChatRef.current = bridge;
			if (bridge) {
				lastNativeMessagesRef.current = { chatId: bridge.chatId, messages: bridge.nativeMessages };
				setActiveChatId(bridge.chatId);
				bumpActive();
				setDockNotice(null);
				if (bgModelRef.current) stopBackground();
				if (current.dockDictation.active) {
					answeringRef.current = null;
					dockTextRef.current = "";
					current.dockDictation.cancel();
				}
				if (current.on && current.boundChat?.id && current.boundChat.id !== bridge.chatId) {
					stopVoiceReply();
					turnRef.current = null;
				}
				return;
			}
			setActiveChatId(null);
			if (
				previous &&
				current.on &&
				turnRef.current &&
				turnRef.current.chatId === previous.chatId &&
				!turnRef.current.done &&
				previous.busy
			) {
				setBoundChat({ id: previous.chatId, title: previous.title, kind: previous.kind });
				const seed =
					lastNativeMessagesRef.current?.chatId === previous.chatId
						? lastNativeMessagesRef.current.messages
						: previous.nativeMessages;
				const model = attachBackgroundModel(previous.chatId, seed);
				void model.resumeStream(true);
			}
		},
		[attachBackgroundModel, latestRef, setBoundChat, stopBackground],
	);

	const syncActiveChat = useCallback(
		(bridge: ActiveChatVoiceBridge) => {
			activeChatRef.current = bridge;
			lastNativeMessagesRef.current = { chatId: bridge.chatId, messages: bridge.nativeMessages };
			const current = latestRef.current;
			if (current.on) bumpActive();
			if (current.boundChat?.id === bridge.chatId && current.boundChat.title !== bridge.title) {
				setBoundChat({ id: bridge.chatId, title: bridge.title, kind: bridge.kind });
			}
		},
		[latestRef, setBoundChat],
	);

	useEffect(() => {
		const onRenamed = (event: Event) => {
			const detail = (event as CustomEvent<{ id: string; title: string }>).detail;
			if (!detail) return;
			setBoundChatState((previous) => {
				if (!previous || previous.id !== detail.id) return previous;
				const updated = { ...previous, title: detail.title };
				writeBoundChat(updated);
				return updated;
			});
		};
		const onDeleted = (event: Event) => {
			const detail = (event as CustomEvent<{ ids: string[] }>).detail;
			if (!detail?.ids) return;
			const removed = new Set(detail.ids);
			setBoundChatState((previous) => {
				if (!previous || !removed.has(previous.id)) return previous;
				writeBoundChat(null);
				stopVoiceReply();
				stopBackground();
				return null;
			});
		};
		window.addEventListener("lanna:chat-renamed", onRenamed);
		window.addEventListener("lanna:chat-deleted", onDeleted);
		return () => {
			window.removeEventListener("lanna:chat-renamed", onRenamed);
			window.removeEventListener("lanna:chat-deleted", onDeleted);
		};
	}, [stopBackground]);

	useServerEvent("turn-started", (payload) => {
		const current = latestRef.current;
		if (!current.on || !current.boundChat || payload.chatId !== current.boundChat.id) return;
		if (activeChatRef.current?.chatId === current.boundChat.id) return;
		if (bgModelRef.current && isTurnRunning(bgModelRef.current.status)) return;
		const seed =
			lastNativeMessagesRef.current?.chatId === current.boundChat.id ? lastNativeMessagesRef.current.messages : [];
		const model = attachBackgroundModel(current.boundChat.id, seed);
		void model.resumeStream(true);
	});

	const openAnswerMic = useCallback(() => {
		const current = latestRef.current;
		if (!current.on || current.pauseReason) return;
		if (current.activeChat) {
			if (
				!current.activeChat.canAnswer ||
				current.activeChat.dictation.active ||
				current.activeChat.dictation.needsSetup
			)
				return;
			answeringRef.current = "chat";
			void current.activeChat.dictation.start();
			return;
		}
		if (current.dockDictation.active || current.dockDictation.needsSetup) return;
		dockTextRef.current = "";
		answeringRef.current = "dock";
		void current.dockDictation.start();
	}, [latestRef]);

	useEffect(() => {
		const turnedOn = on && !wasOnRef.current;
		wasOnRef.current = on;
		const started = sourceBusy && !wasBusyRef.current;
		wasBusyRef.current = sourceBusy;
		if (!on) {
			turnRef.current = null;
			stopBackground();
			const dictation = latestRef.current.dockDictation;
			if (dictation.active) {
				answeringRef.current = null;
				dockTextRef.current = "";
				dictation.cancel();
			}
			return;
		}
		if (!sourceBusy || !sourceChatId) return;
		const existing = turnRef.current;
		if (existing && existing.chatId === sourceChatId && !existing.done) return;
		if (started) {
			stopVoiceReply();
			const { asked, text } = latestRef.current.reply;
			turnRef.current = {
				chatId: sourceChatId,
				armedAsked: asked,
				armedText: text,
				asked: null,
				spoken: 0,
				done: false,
				hadText: false,
			};
			return;
		}
		if (turnedOn) {
			stopVoiceReply();
			const { asked } = latestRef.current.reply;
			turnRef.current = {
				chatId: sourceChatId,
				armedAsked: -1,
				armedText: "",
				asked,
				spoken: 0,
				done: false,
				hadText: false,
			};
		}
	}, [on, sourceBusy, sourceChatId, latestRef, stopBackground]);

	useEffect(() => {
		if (!on) return;
		const turn = turnRef.current;
		if (!turn || turn.done || !sourceChatId || turn.chatId !== sourceChatId) return;
		if (turn.asked === null) {
			if (reply.asked === turn.armedAsked && reply.text === turn.armedText) {
				if (!sourceBusy) turn.done = true;
				return;
			}
			turn.asked = reply.asked;
		}
		if (reply.asked !== turn.asked) return;
		const final = !sourceBusy;
		if (reply.text.trim().length > 0) turn.hadText = true;
		const pieces = voicePieces(reply.text, final, "conversation");
		if (pieces.length > turn.spoken) {
			queueVoiceReply(pieces.slice(turn.spoken));
			turn.spoken = pieces.length;
			const spokenTargets = extractTargetPieces(pieces);
			if (spokenTargets.length > 0) setTargetPieces(spokenTargets);
		}
		if (!final) return;
		turn.done = true;
		if (pieces.length > 0) {
			setLastReplyPieces(pieces);
			setTargetPieces(extractTargetPieces(pieces));
		}
		if (!sourceError && turn.hadText) {
			whenVoiceReplyDone(openAnswerMic);
		}
	}, [on, reply, sourceBusy, sourceChatId, sourceError, openAnswerMic]);

	useEffect(() => {
		if (!on) {
			wasListeningBeforePauseRef.current = false;
			return;
		}
		if (pauseReason) {
			const chatDict = activeChatRef.current?.dictation;
			const dockDict = latestRef.current.dockDictation;
			if (chatDict?.active) {
				wasListeningBeforePauseRef.current = true;
				answeringRef.current = null;
				chatDict.cancel();
			} else if (dockDict.active) {
				wasListeningBeforePauseRef.current = true;
				answeringRef.current = null;
				dockTextRef.current = "";
				dockDict.cancel();
			}
			pauseVoiceReply();
			return;
		}
		const resumedAudio = resumeVoiceReply();
		if (!resumedAudio && wasListeningBeforePauseRef.current) {
			wasListeningBeforePauseRef.current = false;
			openAnswerMic();
		} else {
			wasListeningBeforePauseRef.current = false;
		}
	}, [on, pauseReason, latestRef, openAnswerMic]);

	const activeDictation = activeChat ? activeChat.dictation : dockDictation;
	const activeDictationPhase = activeDictation.phase;
	const dockDictationPhase = dockDictation.phase;

	useEffect(() => {
		if (dockVisible && dockDictationPhase === "connecting" && answeringRef.current === null) {
			answeringRef.current = "dock";
		}
	}, [dockVisible, dockDictationPhase]);

	useEffect(() => {
		if (activeDictationPhase !== "idle" && queue.speaking) stopVoiceReply();
	}, [activeDictationPhase, queue.speaking]);

	useEffect(() => {
		if (activeDictationPhase === "idle") {
			answeringRef.current = null;
			return;
		}
		if (activeDictationPhase !== "recording" || answeringRef.current === null) return;
		const openedAt = Date.now();
		let loudAt = 0;
		const timer = setInterval(() => {
			const now = Date.now();
			const current = latestRef.current;
			const dictation = current.activeChat ? current.activeChat.dictation : current.dockDictation;
			if (dictation.levelRef.current > SPEAKING_RMS) loudAt = now;
			const move = answerMove({
				now,
				openedAt,
				heardAt: dictation.heardRef.current,
				loudAt,
				activityAt: dictation.activityRef.current,
			});
			if (move === "wait") return;
			clearInterval(timer);
			const target = answeringRef.current;
			answeringRef.current = null;
			if (move === "send") {
				if (target === "chat" && current.activeChat) current.activeChat.sendAnswer();
				else current.sendDockAnswer();
			} else {
				dictation.cancel();
			}
		}, ANSWER_TICK_MS);
		return () => clearInterval(timer);
	}, [activeDictationPhase, latestRef]);

	useEffect(() => {
		if (!dockVisible || !queue.speaking) return;
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key === "Escape") {
				event.preventDefault();
				stopVoiceReply();
			}
		};
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, [dockVisible, queue.speaking]);

	const talkFromDock = useCallback(() => {
		const current = latestRef.current;
		if (current.pauseReason) return;
		setSoundOn(true);
		unlockSpeechAudio();
		setDockNotice(null);
		if (current.dockDictation.needsSetup) {
			current.dockDictation.toggle();
			return;
		}
		if (queue.speaking) stopVoiceReply();
		dockTextRef.current = "";
		answeringRef.current = "dock";
		void current.dockDictation.start();
	}, [latestRef, queue.speaking]);

	const stopFromDock = useCallback(() => {
		const current = latestRef.current;
		if (queue.speaking) stopVoiceReply();
		if (current.dockDictation.active) {
			answeringRef.current = null;
			dockTextRef.current = "";
			current.dockDictation.cancel();
		}
		if (bgModelRef.current && current.boundChat && isTurnRunning(bgModelRef.current.status)) {
			stopBackground();
			void fetch("/api/activity/abort", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ kind: "turn", id: current.boundChat.id }),
			}).catch(() => {});
		}
	}, [latestRef, queue.speaking, stopBackground]);

	const sendNowFromDock = useCallback(() => {
		answeringRef.current = null;
		sendDockAnswer();
	}, [sendDockAnswer]);

	const replayFromDock = useCallback(() => {
		if (latestRef.current.pauseReason || lastReplyPieces.length === 0) return;
		setSoundOn(true);
		unlockSpeechAudio();
		setDockNotice(null);
		stopVoiceReply();
		queueVoiceReply(lastReplyPieces);
	}, [lastReplyPieces, latestRef]);

	const replayTargetPiece = useCallback(
		(piece: VoicePiece) => {
			if (latestRef.current.pauseReason) return;
			setSoundOn(true);
			unlockSpeechAudio();
			setDockNotice(null);
			replayVoicePiece(piece);
		},
		[latestRef],
	);

	const resetQuickSession = useCallback(() => {
		stopFromDock();
		turnRef.current = null;
		setBoundChat(null);
		setLastReplyPieces([]);
		setTargetPieces([]);
		setDockNotice(null);
	}, [setBoundChat, stopFromDock]);

	const openInAsk = useCallback(async () => {
		const current = latestRef.current.boundChat;
		if (!current) return;
		if (current.ephemeral) {
			try {
				const response = await fetch(`/api/chats/${encodeURIComponent(current.id)}`, {
					method: "PUT",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ ephemeral: false }),
				});
				if (response.ok) {
					setBoundChat({ id: current.id, title: current.title, kind: current.kind });
				}
			} catch {}
		}
		router.push(`/chat/${encodeURIComponent(current.id)}`);
	}, [latestRef, router, setBoundChat]);

	const cycleMicLanguage = useCallback(() => {
		const index = MIC_LANG_ORDER.indexOf(micLanguage);
		setVoiceMicLanguage(MIC_LANG_ORDER[(index + 1) % MIC_LANG_ORDER.length]!);
	}, [micLanguage]);

	const toggleSlowTarget = useCallback(() => {
		setVoiceSlowTarget(!slowTarget);
	}, [slowTarget]);

	const toggleShareScreen = useCallback(() => {
		setVoiceShareScreen(!shareScreen);
	}, [shareScreen]);

	const closeDock = useCallback(() => {
		stopFromDock();
		setVoiceMode(false);
	}, [stopFromDock]);

	const contextValue = useMemo<VoiceSessionContextValue>(
		() => ({
			on,
			speaking: queue.speaking,
			paused: queue.paused || Boolean(pauseReason),
			pauseReason,
			boundChat,
			registerActiveChat,
			syncActiveChat,
		}),
		[on, queue.speaking, queue.paused, pauseReason, boundChat, registerActiveChat, syncActiveChat],
	);

	const dockBusy = !onActiveChat && isTurnRunning(bgState.status);
	const dockError = dockNotice ?? dockDictation.error ?? (!onActiveChat ? bgState.error : null);

	return (
		<VoiceSessionContext.Provider value={contextValue}>
			{children}
			{dockVisible && (
				<VoiceDock
					chat={boundChat}
					speaking={queue.speaking}
					currentPiece={queue.currentPiece}
					targetPieces={targetPieces}
					pausedReason={pauseReason}
					pageLabel={pageLabel}
					thinking={dockBusy}
					dictationPhase={dockDictation.phase}
					sttEngine={dockDictation.engine}
					heardPreview={dockDictation.preview}
					needsMicSetup={dockDictation.needsSetup}
					micLanguage={micLanguage}
					targetLanguageCode={activeLanguage?.code ?? "sk"}
					targetLanguageName={activeLanguage?.english ?? "Target"}
					slowTarget={slowTarget}
					shareScreen={shareScreen}
					canReplay={lastReplyPieces.length > 0}
					error={dockError}
					onTalk={talkFromDock}
					onStop={stopFromDock}
					onSendNow={sendNowFromDock}
					onReplay={replayFromDock}
					onReplayPiece={replayTargetPiece}
					onReset={resetQuickSession}
					onOpenInAsk={() => void openInAsk()}
					onCycleMicLanguage={cycleMicLanguage}
					onToggleSlowTarget={toggleSlowTarget}
					onToggleShareScreen={toggleShareScreen}
					onClose={closeDock}
				/>
			)}
		</VoiceSessionContext.Provider>
	);
}
