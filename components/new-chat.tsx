"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { ChatDraft, type RecentChat, type WeakTopic } from "@/components/chat-draft";
import { useSetupDialog } from "@/components/chat/use-setup-dialog";
import { AddKeyButton, useStrongKeyless } from "@/components/setup-cta";
import { startChat } from "@/lib/start-chat";

const loadChat = () => import("@/components/chat").then((module) => module.Chat);
const Chat = dynamic(loadChat, { ssr: false });
const SetupDialog = dynamic(() => import("@/components/setup-dialog").then((module) => module.SetupDialog), {
	ssr: false,
});

const NEW_CHAT_PATH = "/chat/new";

interface NewChatProps {
	initialConfigured: boolean;
	language: string;
	weakTopics: readonly WeakTopic[];
	recent: readonly RecentChat[];
}

export function NewChat({ initialConfigured, language, weakTopics, recent }: NewChatProps) {
	const pathname = usePathname();
	const [text, setText] = useState("");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [started, setStarted] = useState<{ id: string; title: string; question: string } | null>(null);
	const [shownPath, setShownPath] = useState(pathname);
	const setup = useSetupDialog(initialConfigured);
	const strongKeyless = useStrongKeyless();
	if (pathname !== shownPath) {
		setShownPath(pathname);
		if (pathname === NEW_CHAT_PATH) setStarted(null);
	}
	// Next.js keeps router state in history entries, so Back or Forward to the chat's address restores this page.
	// A soft refresh there leaves the next Forward on the chat, so the page loads in full.
	const stranded = started === null && pathname !== NEW_CHAT_PATH;
	useEffect(() => {
		if (stranded) window.location.reload();
	}, [stranded]);

	const typing = text !== "";
	useEffect(() => {
		if (typing) void loadChat();
	}, [typing]);

	const ask = async (written: string) => {
		const question = written.trim();
		if (question === "" || busy) return;
		if (!setup.configured || setup.zeroKeys || strongKeyless) {
			setup.openSetup();
			return;
		}
		setBusy(true);
		setError(null);
		try {
			const chat = await startChat(question);
			if (window.location.pathname !== NEW_CHAT_PATH) return;
			setText("");
			setStarted({ ...chat, question });
			window.history.replaceState(null, "", `/chat/${chat.id}`);
		} catch (failure) {
			setError(failure instanceof Error ? failure.message : "The chat could not be started. Try again.");
		} finally {
			setBusy(false);
		}
	};

	if (stranded) return null;
	if (started) {
		return (
			<Chat
				key={started.id}
				chatId={started.id}
				title={started.title}
				initialMessages={[]}
				initialPrompt={started.question}
				initialConfigured
			/>
		);
	}
	return (
		<>
			<ChatDraft
				busy={busy}
				text={text}
				onChange={(next) => {
					setText(next);
					setError(null);
				}}
				onSend={(question) => void ask(question)}
				language={language}
				error={error}
				setup={(setup.zeroKeys || !setup.configured) && <AddKeyButton onOpen={setup.openSetup} />}
				weakTopics={weakTopics}
				recent={recent}
			/>
			{setup.setupOpen && <SetupDialog open onClose={setup.closeSetup} onDone={setup.finishSetup} />}
		</>
	);
}
