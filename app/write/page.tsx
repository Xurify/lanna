import { WriteScreen } from "@/components/writing/write-screen";
import { MISSED_WORDS_PROMPT_ID } from "@/src/core";
import { activeLanguage, currentChapter, writingPromptsFor, writingReady, writingTargets } from "@/src/server";

export const dynamic = "force-dynamic";
export const metadata = { title: "Write" };

export default async function WritePage({ searchParams }: { searchParams: Promise<{ words?: string }> }) {
	const { words } = await searchParams;
	const language = activeLanguage();
	const chapter = currentChapter();
	const missed = words === "missed";
	return (
		<WriteScreen
			key={missed ? MISSED_WORDS_PROMPT_ID : "own"}
			mode={missed ? "missed" : "own"}
			targets={missed ? writingTargets() : []}
			prompts={writingPromptsFor(chapter?.id ?? "")}
			chapterTitle={chapter?.title ?? ""}
			feedbackReady={writingReady()}
			language={{ id: language.id, english: language.english, tag: language.tag }}
		/>
	);
}
