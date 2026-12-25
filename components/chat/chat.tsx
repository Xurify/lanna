"use client";

import dynamic from "next/dynamic";
import { useRef, useState } from "react";
import { ChatBoard, useDrill } from "@/components/chat-board";
import { Composer } from "@/components/chat/composer";
import { Dock } from "@/components/chat/dock";
import { FindInChat } from "@/components/chat/find";
import { PageScroll, PageScrollContent, type PageScrollHandle } from "@/components/chat/page-scroll";
import { senderFor } from "@/components/chat/send-actions";
import { TitleBar } from "@/components/chat/title-bar";
import { Transcript } from "@/components/chat/transcript";
import { useChatDictation } from "@/components/chat/use-chat-dictation";
import { useCompacting } from "@/components/chat/use-compacting";
import { useDraft } from "@/components/chat/use-draft";
import { useEscapeToStop } from "@/components/chat/use-escape-to-stop";
import { useHeldAnswer } from "@/components/chat/use-held-answer";
import { usePageTitleInView } from "@/components/chat/use-page-title-in-view";
import { useRefusalRecovery } from "@/components/chat/use-refusal-recovery";
import { useServerTurnEvents } from "@/components/chat/use-server-turn-events";
import { useSessionRecord } from "@/components/chat/use-session-record";
import { useSessionStart } from "@/components/chat/use-session-start";
import { useSessionTitle } from "@/components/chat/use-session-title";
import { useSettleSync, useStreamFailureRecovery } from "@/components/chat/use-settle-sync";
import { useSetupDialog } from "@/components/chat/use-setup-dialog";
import { useTurnAbort } from "@/components/chat/use-turn-abort";
import { useTurnFlight } from "@/components/chat/use-turn-flight";
import { useTurnStartAdoption } from "@/components/chat/use-turn-start-adoption";
import { SendReply } from "@/components/chat/send-reply";
import { useChatSession } from "@/components/session/use-chat-session";
import { isTurnRunning } from "@/components/session/state";
import { AddKeyButton } from "@/components/setup-cta";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import type { AskedAbout, LannaMessage } from "@/src/core";

const SetupDialog = dynamic(() => import("@/components/setup-dialog").then((module) => module.SetupDialog), {
	ssr: false,
});

const ROOM_ABOVE_DOCK = 96;
const FIRST_DOCK_HEIGHT = 128;

interface ChatProps {
	chatId: string;
	title: string;
	initialMessages: LannaMessage[];
	initialError?: string;
	initialPrompt?: string;
	initiallyInFlight?: boolean;
	initiallyCompacting?: boolean;
	initialConfigured?: boolean;
	about?: AskedAbout | null;
}

export function Chat(props: ChatProps) {
	const { chatId, initialMessages, initialPrompt, initiallyInFlight = false, about = null } = props;
	const session = useChatSession({ chatId, initialMessages, initialError: props.initialError, initiallyInFlight });
	const { messages, status, error, send, continueIfOwed, setMessages, clearError } = session;
	const compacting = useCompacting(chatId, props.initiallyCompacting ?? false);
	const record = useSessionRecord({ chatId, setMessages, continueIfOwed, adoptRecord: session.adoptRecord });
	const { syncFromServer } = record;
	const flight = useTurnFlight({ initiallyInFlight, status, resumeStream: session.resumeStream, syncFromServer });
	const { turnInFlight, setTurnInFlight } = flight;
	session.setReattachSettled(flight.settleAttachedTurn);
	const localStream = isTurnRunning(status);
	const busy = localStream || turnInFlight;

	const settleAnnouncedRef = useRef(false);
	useSessionStart({ initialMessages, initialPrompt, turnInFlight, send, continueIfOwed });
	useTurnStartAdoption(status, record.adoptAppendOnly);
	useSettleSync({ status, syncFromServer, settleAnnouncedRef });
	useStreamFailureRecovery({ chatId, status, setTurnInFlight, syncFromServer });
	useServerTurnEvents({
		chatId,
		status,
		localStream,
		turnInFlight,
		attachToRunningTurn: flight.attachToRunningTurn,
		setTurnInFlight,
		clearError,
		syncFromServer,
		settleAnnouncedRef,
	});

	const draft = useDraft();
	const { textRef, applyText } = draft;
	const inputRef = useRef<HTMLTextAreaElement>(null);
	const unsentRef = useRef<string | null>(null);
	const dictation = useChatDictation({ textRef, applyText, composerInputRef: inputRef });
	const setup = useSetupDialog(props.initialConfigured ?? false);
	useRefusalRecovery({
		chatId,
		error,
		setMessages,
		clearError,
		draftRef: unsentRef,
		applyText,
		openSetup: setup.openSetup,
	});
	const held = useHeldAnswer({ busy, compacting, error, send, applyText, draftRef: unsentRef });
	const stop = useTurnAbort({
		chatId,
		localStream,
		stop: session.stop,
		releaseHeldAnswer: held.releaseHeldAnswer,
	});
	const escape = useEscapeToStop(busy && !setup.setupOpen);
	const sender = senderFor({ busy, compacting, dictation, textRef, applyText, unsentRef, send, hold: held.holdAnswer });

	const title = useSessionTitle({ chatId, initialTitle: props.title });
	const { pageTitleInView, setPageTitle } = usePageTitleInView();
	const drill = useDrill(messages, title.titleText);
	const pageRef = useRef<HTMLDivElement>(null);
	const scrollRef = useRef<PageScrollHandle>(null);
	const [dockHeight, setDockHeight] = useState(FIRST_DOCK_HEIGHT);

	return (
		<div className="flex h-dvh" data-own-scroll>
			<div className="flex min-w-0 flex-1 flex-col">
				<TitleBar chatId={chatId} title={title} titleOnPage={pageTitleInView} record={session.nativeMessages} />
				<FindInChat pageRef={pageRef} stopFollowing={() => scrollRef.current?.stopScroll()} />
				<div ref={pageRef} className="relative flex min-h-0 flex-1">
					<PageScroll handle={scrollRef}>
						<PageScrollContent>
							<SendReply value={sender.pickReply}>
								<Transcript
									about={about}
									messages={messages}
									status={status}
									busy={busy}
									turnInFlight={turnInFlight}
									compacting={compacting}
									error={error}
									heldAnswer={held.heldAnswer}
									drill={drill}
									onPageTitle={setPageTitle}
									onPickReply={sender.pickReply}
								/>
							</SendReply>
							<div aria-hidden style={{ height: dockHeight + ROOM_ABOVE_DOCK }} />
						</PageScrollContent>
						<Dock
							onHeight={setDockHeight}
							setup={(setup.zeroKeys || !setup.configured) && <AddKeyButton onOpen={setup.openSetup} />}
							composer={
								<Composer
									busy={busy}
									messages={messages}
									draft={draft.parts}
									onDraft={applyText}
									inputRef={inputRef}
									dictation={dictation}
									canSend={(draft.text.trim() !== "" || dictation.active) && !compacting}
									onSend={sender.send}
									onStop={stop}
								/>
							}
						/>
					</PageScroll>
					<ChatBoard messages={messages} drill={drill} />
				</div>
			</div>
			{escape.asking && (
				<ConfirmDialog
					testId="stop-answer"
					title="Stop the tutor’s answer?"
					confirm="Stop"
					cancel="Let it finish"
					onCancel={escape.close}
					onConfirm={() => {
						escape.close();
						stop();
					}}
				>
					What it has written so far stays in the chat.
				</ConfirmDialog>
			)}
			{setup.setupOpen && <SetupDialog open onClose={setup.closeSetup} onDone={setup.finishSetup} />}
		</div>
	);
}
