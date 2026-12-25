import { Chat } from "@/components/chat";
import { SessionGone } from "@/components/session-gone";
import { readyToChat } from "@/src/core";
import {
	askedAbout,
	compactionInFlight,
	getChat,
	isTurnRunning,
	readSettings,
	trashedChat,
	turnFailure,
} from "@/src/server";

export const dynamic = "force-dynamic";

export default async function ChatPage({
	params,
	searchParams,
}: {
	params: Promise<{ id: string }>;
	searchParams: Promise<{ prompt?: string }>;
}) {
	const [{ id }, { prompt }] = await Promise.all([params, searchParams]);
	const chat = getChat(id);
	if (!chat) return <SessionGone id={id} trashed={trashedChat(id)} />;
	const record = readSettings();
	return (
		<Chat
			key={chat.id}
			chatId={chat.id}
			title={chat.title}
			initialMessages={chat.messages}
			initialError={turnFailure(chat.id)}
			initialConfigured={readyToChat(record?.models)}
			initialPrompt={prompt}
			about={askedAbout(chat.id)}
			initiallyInFlight={isTurnRunning(chat.id)}
			initiallyCompacting={compactionInFlight(chat.id)}
		/>
	);
}
