import type { ReactNode } from "react";
import { Markdown } from "@/components/markdown";
import { TutorWriting } from "@/components/chat-voice";
import { SketchFigure } from "@/components/sketch-figure";
import { cn } from "@/lib/utils";
import { CHAT_RECORD_TOOLS, repeatsEarlierText, type LannaViewMessage, type LannaViewPart } from "@/src/core";
import type { PdfResult, ResearchResult } from "@/src/core";

interface TutorReplyProps {
	message: LannaViewMessage;
	writing: boolean;
	recede: boolean;
}

export function TutorReply({ message, writing, recede }: TutorReplyProps) {
	const shown = message.parts.filter(
		(part, index) => part.type !== "text" || !repeatsEarlierText(message.parts, index),
	);
	return (
		<article
			data-word-lookup-enabled="true"
			className={cn(
				"lanna-voice flex w-full min-w-0 flex-col gap-3",
				writing && "lanna-writing",
				recede && "lanna-recede",
			)}
		>
			{shown.map((part, index) => (
				<ReplyPart
					key={part.id ?? part.toolCallId ?? index}
					part={part}
					writing={writing}
					last={index === shown.length - 1}
				/>
			))}
		</article>
	);
}

function ReplyPart({ part, writing, last }: { part: LannaViewPart; writing: boolean; last: boolean }): ReactNode {
	switch (part.type) {
		case "text":
			return <Markdown>{part.text ?? ""}</Markdown>;
		case "reasoning":
			return writing && last ? <TutorWriting /> : null;
		case "past-exercise":
			return <PastExercise heading={String(part.heading)} text={part.text ?? ""} />;
		case "tool-draw":
			return <Drawing part={part} writing={writing} />;
		case "tool-research":
			return <SourceNotes part={part} writing={writing} doing="Looking it up" />;
		case "tool-pdf":
			return <SourceNotes part={part} writing={writing} doing="Reading the PDF" />;
		default:
			return writing && last && part.state === "output-error" && !isRecordKeeping(part) ? (
				<TutorWriting>Trying again…</TutorWriting>
			) : null;
	}
}

function isRecordKeeping(part: LannaViewPart): boolean {
	return CHAT_RECORD_TOOLS.has(part.type.replace("tool-", ""));
}

function isSettled(part: LannaViewPart): boolean {
	return part.state === "output-available" || part.state === "output-error";
}

function Drawing({ part, writing }: { part: LannaViewPart; writing: boolean }) {
	const drawn = part.state === "output-available" && (part.output as { svg?: string } | null)?.svg;
	if (drawn) return <SketchFigure source={drawn} incomplete={false} />;
	return writing && !isSettled(part) ? <SketchFigure source="" incomplete /> : null;
}

function PastExercise({ heading, text }: { heading: string; text: string }) {
	return (
		<section data-testid="past-exercise" className="q-card p-4 font-ui">
			<h3 className="mb-1 text-xs font-semibold text-ink-3">{heading}</h3>
			<Markdown>{text}</Markdown>
		</section>
	);
}

function SourceNotes({ part, writing, doing }: { part: LannaViewPart; writing: boolean; doing: string }) {
	if (!isSettled(part)) return writing ? <TutorWriting>{doing}…</TutorWriting> : null;
	const notes = part.state === "output-available" ? (part.output as Partial<ResearchResult & PdfResult> | null) : null;
	if (!notes?.brief) return null;
	const sources = notes.sources ?? [];
	const pages = notes.pagesRead ?? [];
	return (
		<details data-testid="source-notes" className="group q-card px-4 py-3 font-ui text-sm">
			<summary className="cursor-pointer text-ink-2 marker:text-ink-4 hover:text-foreground">
				{sources.length > 0 ? `What it found in ${countOf(sources.length, "source")}` : "What it read"}
				{pages.length > 0 && <span className="text-ink-3"> · {countOf(pages.length, "page")}</span>}
			</summary>
			<div className="mt-3">
				<Markdown>{notes.brief}</Markdown>
			</div>
			{sources.length > 0 && (
				<ul className="mt-3 flex flex-col gap-1">
					{sources.map((source) => (
						<li key={source.url} className="truncate">
							<a
								href={source.url}
								target="_blank"
								rel="noreferrer"
								className="text-teal-2 underline-offset-4 hover:underline"
							>
								{source.title}
							</a>
						</li>
					))}
				</ul>
			)}
			{pages.length > 0 && <p className="mt-3 text-xs text-ink-3">Pages {pages.join(", ")}</p>}
		</details>
	);
}

function countOf(count: number, noun: string): string {
	return `${count} ${noun}${count === 1 ? "" : "s"}`;
}
