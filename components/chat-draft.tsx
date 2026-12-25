"use client";

import Link from "next/link";
import { useEffect, useRef, type ReactNode } from "react";
import { CornerDownLeftIcon } from "lucide-react";
import { ChatAttachMenu } from "@/components/chat-attach-menu";
import { DiacriticBar } from "@/components/diacritic-bar";
import { DictationButton } from "@/components/dictation";
import { joinDictation, useDictation } from "@/components/use-dictation";
import { DraftField, useDraftField } from "@/components/draft-field";
import { Arrow, Box, Figure, Line, Loop, Note, Patch, Sheet } from "@/components/lesson/ink";
import { SidebarToggle } from "@/components/sidebar";
import { cn } from "@/lib/utils";
import { splitDraft, timeAgo } from "@/src/core";

const IDEAS = [
	"Explain the cases with a drawing",
	"This, that and that over there",
	"The past tense",
	"How do I say that I like something?",
];

export interface WeakTopic {
	title: string;
	accuracy: number;
}

export interface RecentChat {
	id: string;
	title: string;
	updatedAt: string;
}

function DeskSketch() {
	return (
		<Sheet viewBox="0 0 340 132" className="h-auto w-full max-w-[340px]">
			<Line from={[14, 104]} to={[326, 104]} seed={1} tone="soft" />
			<Figure x={70} ground={104} seed={10} reach="right" />
			<Box x={170} y={52} width={92} height={52} seed={20} tone="soft" delay={0.3} />
			<Line from={[180, 66]} to={[232, 66]} seed={21} tone="soft" delay={0.4} />
			<Line from={[180, 78]} to={[250, 78]} seed={22} tone="soft" delay={0.45} />
			<Patch cx={222} cy={90} rx={24} ry={7} seed={30} delay={0.6} />
			<Line from={[200, 90]} to={[244, 90]} seed={23} delay={0.65} />
			<Arrow from={[100, 60]} to={[164, 72]} seed={40} bend={-14} delay={0.8} />
			<Loop cx={292} cy={44} rx={16} seed={50} tone="soft" delay={1} />
			<Note x={292} y={50} tone="mark" delay={1.1}>
				?
			</Note>
		</Sheet>
	);
}

interface ChatDraftProps {
	busy: boolean;
	text: string;
	onChange: (value: string) => void;
	onSend: (question: string) => void;
	language: string;
	error?: string | null;
	setup?: ReactNode;
	weakTopics?: readonly WeakTopic[];
	recent?: readonly RecentChat[];
}

export function ChatDraft(props: ChatDraftProps) {
	const { busy, text, onChange, onSend, language, error, setup, weakTopics = [], recent = [] } = props;
	const inputRef = useRef<HTMLTextAreaElement>(null);
	const written = useRef(text);
	written.current = text;
	const change = (next: string) => {
		written.current = next;
		onChange(next);
	};
	const field = useDraftField({ draft: splitDraft(text), onDraft: change, inputRef });
	const dictation = useDictation((spoken) => change(joinDictation(written.current, spoken)));
	const canSend = !busy && field.paste.state !== "uploading" && (text.trim() !== "" || dictation.active);
	const send = () => {
		if (!canSend) return;
		void dictation.finish().then((heard) => heard && onSend(written.current));
	};
	const pick = (question: string) => {
		change(question);
		inputRef.current?.focus();
	};
	useEffect(() => inputRef.current?.focus(), []);

	return (
		<div className="relative flex h-dvh flex-col" data-testid="draft-surface">
			<header className="lanna-drag absolute inset-x-0 top-0 z-10 flex h-13 items-center px-3">
				<SidebarToggle />
			</header>
			<div className="min-h-0 flex-1 overflow-y-auto">
				<div className="mx-auto flex w-full max-w-[44rem] flex-col px-6 pt-16 pb-20 max-sm:px-4 max-sm:pt-14">
					<DeskSketch />
					<h1 className="mt-6 font-ui text-4xl leading-tight font-semibold tracking-[-0.025em] text-foreground max-sm:text-3xl">
						What’s on your mind?
					</h1>
					<p className="mt-3 max-w-xl text-base leading-relaxed text-ink-2">
						A {language} word you keep forgetting, a sentence you got wrong, a rule that won’t stick.
					</p>
					<div
						data-testid="composer"
						className="mt-8 rounded-2xl border border-line-2 bg-card transition-colors focus-within:border-ink-3"
					>
						<DraftField
							field={field}
							dictation={dictation}
							onSend={send}
							label="Ask your tutor"
							placeholder="Paste it or describe it"
							attachmentsClass="px-4 pt-3"
							className="max-h-60 min-h-20 px-5 pt-4 font-ui text-lg leading-snug text-foreground placeholder:text-ink-4"
						/>
						<div className="flex min-w-0 items-center gap-2 px-3 pb-3">
							<DictationButton dictation={dictation} />
							<ChatAttachMenu {...field.attachMenu} />
							<span className="flex-1" />
							{setup}
							<span className="hidden shrink-0 font-ui text-xs text-ink-3 sm:pointer-fine:inline">Enter to ask</span>
							<button
								type="button"
								onClick={send}
								disabled={!canSend}
								aria-label="Ask"
								className="lanna-press q-hit flex size-9 shrink-0 items-center justify-center rounded-full bg-teal text-primary-foreground transition-[background-color,opacity] hover:bg-teal-2 disabled:opacity-40"
							>
								<CornerDownLeftIcon className="size-4" />
							</button>
						</div>
					</div>
					{error && (
						<p role="alert" className="mt-2 font-ui text-sm text-miss">
							{error}
						</p>
					)}
					<div className="mt-2">
						<DiacriticBar />
					</div>
					<div className="mt-10 grid gap-8 sm:grid-cols-2" data-testid="draft-suggestions">
						{weakTopics.length > 0 && (
							<Suggestions title="From your mistakes">
								{weakTopics.map(({ title, accuracy }) => (
									<Suggestion
										key={title}
										detail={`${Math.round(accuracy * 100)}% right`}
										onPick={() => pick(`Help me with ${title}: why do I get it wrong?`)}
									>
										{title}
									</Suggestion>
								))}
							</Suggestions>
						)}
						{recent.length > 0 && (
							<Suggestions title="Pick up again">
								{recent.map((chat) => (
									<Link key={chat.id} href={`/chat/${chat.id}`} className={SUGGESTION}>
										<span className="min-w-0 truncate font-ui text-[15px] text-foreground">{chat.title}</span>
										<span className="shrink-0 font-ui text-xs text-ink-3" suppressHydrationWarning>
											{timeAgo(chat.updatedAt)}
										</span>
									</Link>
								))}
							</Suggestions>
						)}
						{(weakTopics.length === 0 || recent.length === 0) && (
							<Suggestions title="Try one of these">
								{IDEAS.map((idea) => (
									<Suggestion key={idea} onPick={() => pick(idea)}>
										{idea}
									</Suggestion>
								))}
							</Suggestions>
						)}
					</div>
				</div>
			</div>
		</div>
	);
}

const SUGGESTION =
	"flex w-full items-baseline justify-between gap-4 rounded-lg px-3 py-2.5 text-start transition-colors hover:bg-well";

function Suggestions({ title, children }: { title: string; children: ReactNode }) {
	return (
		<section className="min-w-0">
			<h2 className="px-3 font-ui text-xs font-semibold text-ink-3">{title}</h2>
			<div className="mt-1.5 flex flex-col">{children}</div>
		</section>
	);
}

function Suggestion({ children, onPick, detail }: { children: ReactNode; onPick: () => void; detail?: string }) {
	return (
		<button type="button" onClick={onPick} className={cn("lanna-press", SUGGESTION)}>
			<span className="font-ui text-[15px] text-foreground">{children}</span>
			{detail && <span className="shrink-0 font-ui text-xs tabular-nums text-ink-3">{detail}</span>}
		</button>
	);
}
