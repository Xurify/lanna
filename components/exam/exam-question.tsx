"use client";

import { useEffect, useRef, useState } from "react";
import { SnailIcon, Volume2Icon } from "lucide-react";
import { DiacriticBar } from "@/components/diacritic-bar";
import { speak, useActiveLanguage } from "@/components/speech";
import { OptionTile } from "@/components/task-frame";
import { CapLabel } from "@/components/ui/cap-label";
import { Input } from "@/components/ui/input";
import type { ExamAnswer, ExamItem } from "@/src/core";

export const EXAM_FORM = "exam-answer";

const HINT_LABEL: Record<NonNullable<ExamItem["hintIs"]>, string> = {
	meaning: "means",
	base: "base form",
	pair: "one of",
};

const QUESTION: Record<ExamItem["ask"], string> = {
	choose: "Which one fits?",
	type: "Type the missing word",
	listen: "Which word do you hear?",
	reply: "What do you answer?",
};

function Blank({ item }: { item: ExamItem }) {
	return (
		<>
			{item.before}
			<span className="q-blank mx-0.5 w-[5ch]" role="img" aria-label="blank" />
			{item.after}
		</>
	);
}

function Hints({ item, lang }: { item: ExamItem; lang?: string }) {
	if (!item.hintIs || !item.hint) return null;
	return (
		<p className="mt-3 flex flex-wrap gap-2 font-prose text-base text-ink-2">
			<span className="q-pair" data-testid="exam-hint">
				<s>{HINT_LABEL[item.hintIs]}</s>
				<span lang={item.hintIs === "meaning" ? undefined : lang}>{item.hint}</span>
			</span>
			{item.person && (
				<span className="q-pair">
					<s>for</s>
					<span>{item.person}</span>
				</span>
			)}
		</p>
	);
}

function Voice({ item }: { item: ExamItem }) {
	const [reading, setReading] = useState<"no" | "chosen" | "failed">("no");
	const play = (slow = false) => {
		void speak(item.sentence, undefined, slow ? { slow } : {}).catch(() => setReading("failed"));
	};
	useEffect(() => {
		let isCurrent = true;
		speak(item.sentence).catch(() => isCurrent && setReading("failed"));
		return () => {
			isCurrent = false;
		};
	}, [item.sentence]);
	return (
		<div className="mt-5">
			<div className="flex flex-wrap items-center gap-2">
				<button type="button" onClick={() => play()} className="q-btn sec" data-testid="exam-play">
					<Volume2Icon className="size-4" strokeWidth={1.6} />
					<CapLabel>Play again</CapLabel>
				</button>
				<button type="button" onClick={() => play(true)} className="q-btn sec">
					<SnailIcon className="size-4" strokeWidth={1.6} />
					<CapLabel>Play slowly</CapLabel>
				</button>
				{reading === "no" && (
					<button type="button" onClick={() => setReading("chosen")} className="q-btn ghost" data-testid="exam-read">
						I can’t listen now
					</button>
				)}
			</div>
			{reading !== "no" && (
				<p className="mt-3 text-pretty font-prose text-base text-ink-2" role="status" data-testid="exam-reading">
					{reading === "failed" && "The voice did not load. "}
					Choose by meaning: “{item.translation}” <span className="text-ink-3">{item.hint}</span>
				</p>
			)}
		</div>
	);
}

export function ExamQuestion({
	item,
	answer,
	settled,
	onAnswer,
}: {
	item: ExamItem;
	answer: ExamAnswer | undefined;
	settled: boolean;
	onAnswer: (answer: ExamAnswer) => void;
}) {
	const lang = useActiveLanguage();
	const [given, setGiven] = useState("");
	const field = useRef<HTMLInputElement>(null);
	const isTyped = item.ask === "type";

	useEffect(() => {
		if (isTyped) field.current?.focus({ preventScroll: true });
	}, [isTyped]);

	return (
		<>
			<p className="font-ui text-sm font-medium text-ink-2">{QUESTION[item.ask]}</p>
			<p
				className="mt-2 text-pretty font-prose text-2xl font-semibold leading-snug tracking-tight text-foreground sm:text-4xl sm:leading-snug"
				lang={lang?.code}
				data-testid="exam-sentence"
				data-word-lookup-enabled={settled ? "true" : "false"}
			>
				{item.prompt ? item.prompt.text : <Blank item={item} />}
			</p>
			{isTyped && <p className="mt-2 text-pretty font-prose text-base text-ink-3">{item.translation}</p>}
			<Hints item={item} lang={lang?.code} />
			{item.ask === "listen" && <Voice item={item} />}
			{isTyped ? (
				<form
					id={EXAM_FORM}
					className="mt-6"
					onSubmit={(event) => {
						event.preventDefault();
						if (!settled && given.trim()) onAnswer(given.trim());
					}}
				>
					<label htmlFor="exam-typed" className="mb-1.5 block font-ui text-sm font-medium text-ink-2">
						Your answer
					</label>
					<Input
						ref={field}
						id="exam-typed"
						type="text"
						value={given}
						readOnly={settled}
						onChange={(event) => setGiven(event.target.value)}
						lang={lang?.code}
						autoComplete="off"
						autoCorrect="off"
						autoCapitalize="off"
						spellCheck={false}
						className="h-12 max-w-md font-prose text-xl md:text-xl"
						data-testid="exam-input"
					/>
					{!settled && <DiacriticBar variant="keys" className="mt-4" />}
				</form>
			) : (
				<div
					className={item.ask === "reply" ? "mt-7 grid gap-3" : "mt-7 grid gap-3 sm:grid-cols-2"}
					data-testid="exam-options"
				>
					{item.options?.map((option, i) => (
						<OptionTile
							key={option}
							n={i + 1}
							lang={lang?.code}
							testId={`exam-option-${i}`}
							disabled={settled}
							onClick={() => onAnswer(i)}
							state={!settled ? "idle" : option === item.answer ? "right" : answer === i ? "wrong" : "dim"}
						>
							{option}
						</OptionTile>
					))}
				</div>
			)}
		</>
	);
}
