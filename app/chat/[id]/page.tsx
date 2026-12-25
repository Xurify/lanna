import { Chat } from "@/components/chat";
import { DeletedChat, MissingChat } from "@/components/missing-chat";
import { readyToChat } from "@/src/core";
import { askedAbout, compactionInFlight, chatStore, isTurnRunning, readSettings, turnFailure } from "@/src/server";

export const dynamic = "force-dynamic";

interface ChatAddress {
	params: Promise<{ id: string }>;
	searchParams: Promise<{ prompt?: string | string[] }>;
}

export default async function ChatPage(page: ChatAddress) {
	const { id } = await page.params;
	const { prompt } = await page.searchParams;
	const chat = chatStore.get(id);
	if (!chat) return chatStore.inTrash(id) ? <DeletedChat id={id} /> : <MissingChat />;
	return (
		<Chat
			key={chat.id}
			chatId={chat.id}
			title={chat.title}
			initialMessages={chat.messages}
			initialError={turnFailure(chat.id)}
			initialConfigured={readyToChat(readSettings()?.models)}
			initialPrompt={typeof prompt === "string" ? prompt : undefined}
			about={askedAbout(chat.id)}
			initiallyInFlight={isTurnRunning(chat.id)}
			initiallyCompacting={compactionInFlight(chat.id)}
		/>
	);
}
