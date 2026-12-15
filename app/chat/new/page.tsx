import { NewSession } from "@/components/new-session";
import { activeLanguage, listChats, readSettingsRecord, weakestTopics } from "@/src/server";
import { slotsConfigured } from "@/src/core";

export const dynamic = "force-dynamic";

export default async function NewSessionPage({ searchParams }: { searchParams: Promise<{ mode?: string }> }) {
	const { mode } = await searchParams;
	return (
		<NewSession
			initialConfigured={slotsConfigured(readSettingsRecord()?.models)}
			mode={mode === "practice" ? mode : "chat"}
			language={activeLanguage().english}
			weakTopics={weakestTopics(3)}
			recent={listChats()
				.filter((c) => c.kind === "chat" && !c.archived)
				.slice(0, 3)
				.map((c) => ({ id: c.id, title: c.title, updatedAt: c.updatedAt }))}
		/>
	);
}
