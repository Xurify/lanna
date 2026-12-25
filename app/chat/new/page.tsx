import { NewChat } from "@/components/new-chat";
import { slotsConfigured } from "@/src/core";
import { activeLanguage, listChats, readSettingsRecord, weakestTopics } from "@/src/server";

export const dynamic = "force-dynamic";

export default function NewChatPage() {
	const recent = listChats()
		.filter((chat) => !chat.archived)
		.slice(0, 3);
	return (
		<NewChat
			initialConfigured={slotsConfigured(readSettingsRecord()?.models)}
			language={activeLanguage().english}
			weakTopics={weakestTopics(3)}
			recent={recent.map(({ id, title, updatedAt }) => ({ id, title, updatedAt }))}
		/>
	);
}
