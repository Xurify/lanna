import { NewChat } from "@/components/new-chat";
import { readyToChat } from "@/src/core";
import { activeLanguage, chatStore, readSettings, weakestTopics } from "@/src/server";

export const dynamic = "force-dynamic";

export default function NewChatPage() {
	const recent = chatStore
		.list()
		.filter((chat) => !chat.archived)
		.slice(0, 3);
	return (
		<NewChat
			initialConfigured={readyToChat(readSettings()?.models)}
			language={activeLanguage().english}
			weakTopics={weakestTopics(3)}
			recent={recent.map(({ id, title, updatedAt }) => ({ id, title, updatedAt }))}
		/>
	);
}
