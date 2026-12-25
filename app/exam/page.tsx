import { notFound } from "next/navigation";
import { ExamPlayer } from "@/components/exam/exam-player";
import { allChapters } from "@/src/core";
import { examPage, type ExamPage } from "@/src/server";

export const metadata = { title: "Exam" };

export const dynamic = "force-dynamic";

export default async function ExamPage({ searchParams }: { searchParams: Promise<{ chapter?: string }> }) {
	const { chapter } = await searchParams;
	const ch = allChapters().find((c) => c.id === chapter);
	if (!ch) notFound();
	let page: ExamPage = { draw: null };
	try {
		page = examPage(ch.id);
	} catch {
		page = { draw: null };
	}
	return <ExamPlayer chapterId={ch.id} title={ch.title} initial={page.draw} locked={page.locked} opens={page.opens} />;
}
