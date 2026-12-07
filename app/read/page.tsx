import { Reader } from "@/components/reading/reader";
import { keepChapterStories, keepChapterStory, readingState } from "@/src/server";

export const metadata = { title: "Read" };

export const dynamic = "force-dynamic";

export default async function ReadPage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
	const { id } = await searchParams;
	let state = null;
	let story = null;
	try {
		await keepChapterStories();
		if (id) story = await keepChapterStory(id);
		state = readingState(new Date().getTimezoneOffset(), undefined, { topUpShelf: false });
	} catch {
		state = null;
	}
	return <Reader key={id ?? "library"} initial={state} initialStory={story} />;
}
