"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { LoaderCircleIcon, RepeatIcon } from "lucide-react";
import { DiacriticBar } from "@/components/diacritic-bar";
import { SidebarToggle } from "@/components/sidebar";
import { NotSaved } from "@/components/task-frame";
import { CapLabel } from "@/components/ui/cap-label";
import { Textarea } from "@/components/ui/textarea";
import { useActiveTime } from "@/components/use-active-time";
import { MarkedText } from "@/components/writing/marked-text";
import { SlipPanel, type SlipProgress } from "@/components/writing/slip-panel";
import { WrittenSummary } from "@/components/writing/written-summary";
import {
	MISSED_WORDS_PROMPT_ID,
	WRITING_MAX_CHARS,
	type FixVerdict,
	type WritingCheck,
	type WritingOutcome,
	type WritingPrompt,
	type WritingSlip,
	type WritingTarget,
} from "@/src/core";

type Stage = "write" | "read" | "done";

interface WriteScreenProps {
	mode: "own" | "missed";
	targets: WritingTarget[];
	prompts: WritingPrompt[];
	chapterTitle: string;
	feedbackReady: boolean;
	language: { id: string; english: string; tag: string };
}

async function send<T>(url: string, body: unknown): Promise<T> {
	const response = await fetch(url, {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify(body),
	});
	const data = (await response.json().catch(() => ({}))) as T & { message?: string };
	if (!response.ok) throw new Error(data.message ?? "The check could not be reached.");
	return data;
}

const spotKey = (slip: WritingSlip) => `${slip.rule}:${slip.found}`;

function carryProgress(
	slips: readonly WritingSlip[],
	before: readonly WritingSlip[],
	progress: Readonly<Record<string, SlipProgress>>,
): Record<string, SlipProgress> {
	const earlier = new Map(before.map((slip) => [spotKey(slip), progress[slip.id]]));
	return Object.fromEntries(
		slips.map((slip) => [
			slip.id,
			earlier.get(spotKey(slip)) ?? { help: 0, attempt: slip.found, state: "open" as const },
		]),
	);
}

export function WriteScreen({ mode, targets, prompts, chapterTitle, feedbackReady, language }: WriteScreenProps) {
	const [stage, setStage] = useState<Stage>("write");
	const [turn, setTurn] = useState(0);
	const [text, setText] = useState("");
	const [draftSaved, setDraftSaved] = useState(true);
	const [check, setCheck] = useState<WritingCheck | null>(null);
	const [progress, setProgress] = useState<Record<string, SlipProgress>>({});
	const [active, setActive] = useState<string | null>(null);
	const [outcome, setOutcome] = useState<WritingOutcome | null>(null);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const [notSaved, setNotSaved] = useState(false);
	const main = useRef<HTMLElement>(null);
	const textarea = useRef<HTMLTextAreaElement>(null);
	const finishButton = useRef<HTMLButtonElement>(null);
	const timing = useRef(false);
	const spent = useRef(0);
	const time = useActiveTime("writing", "interactive", { start: false });

	const prompt = prompts[turn % prompts.length]!;
	const promptId = mode === "missed" ? MISSED_WORDS_PROMPT_ID : prompt.id;
	const draftKey = `lanna-write:${language.id}:${mode}`;

	useEffect(() => {
		try {
			setText(localStorage.getItem(draftKey) ?? "");
		} catch {
			setDraftSaved(false);
		}
	}, [draftKey]);

	const show = useCallback((next: Stage) => {
		setStage(next);
		requestAnimationFrame(() => {
			window.scrollTo({ top: 0 });
			main.current?.querySelector("h1")?.focus({ preventScroll: true });
		});
	}, []);

	const keepDraft = (value: string) => {
		try {
			if (value) localStorage.setItem(draftKey, value);
			else localStorage.removeItem(draftKey);
			setDraftSaved(true);
		} catch {
			setDraftSaved(false);
		}
	};

	const edit = (value: string) => {
		if (!timing.current) {
			time.restart();
			timing.current = true;
		}
		setText(value);
		setError("");
		keepDraft(value);
	};

	const read = async () => {
		if (busy || !text.trim()) return;
		setBusy(true);
		setError("");
		try {
			const found = await send<WritingCheck>("/api/write", { text });
			const carried = carryProgress(found.slips, check?.slips ?? [], progress);
			setCheck(found);
			setProgress(carried);
			setActive(found.slips.find((slip) => carried[slip.id]!.state === "open")?.id ?? null);
			show("read");
		} catch (failure) {
			setError(failure instanceof Error ? failure.message : "The check could not be reached.");
		} finally {
			setBusy(false);
		}
	};

	const finish = async () => {
		if (busy || !check) return;
		setBusy(true);
		setNotSaved(false);
		if (timing.current) {
			spent.current += time.finish();
			timing.current = false;
		}
		try {
			const result = await send<WritingOutcome>("/api/write/finish", {
				text: check.text,
				prompt: promptId,
				slips: check.slips.map((slip) => {
					const mine = progress[slip.id]!;
					return { id: slip.id, help: mine.help, ...(mine.state === "fixed" ? { fix: mine.attempt } : {}) };
				}),
				ms: spent.current,
				tz: new Date().getTimezoneOffset(),
			});
			spent.current = 0;
			keepDraft("");
			setOutcome(result);
			show("done");
		} catch {
			setNotSaved(true);
		} finally {
			setBusy(false);
		}
	};

	const settle = (id: string) => {
		const slips = check?.slips ?? [];
		const from = slips.findIndex((slip) => slip.id === id);
		const next = [...slips.slice(from + 1), ...slips.slice(0, from)].find(
			(slip) => progress[slip.id]!.state === "open",
		);
		setActive(next?.id ?? null);
		if (!next) requestAnimationFrame(() => finishButton.current?.focus({ preventScroll: true }));
	};

	const again = () => {
		setText("");
		setCheck(null);
		setProgress({});
		setOutcome(null);
		setTurn((n) => n + 1);
		show("write");
	};

	const slips = check?.slips ?? [];
	const open = slips.filter((slip) => progress[slip.id]?.state === "open").length;
	const picked = slips.findIndex((slip) => slip.id === active);
	const nothingMissed = mode === "missed" && targets.length === 0;

	return (
		<div className="min-h-dvh bg-background">
			<header className="flex h-14 items-center px-3">
				<SidebarToggle />
			</header>
			<main
				ref={main}
				className="mx-auto w-full max-w-3xl px-4 pb-16 pt-5 sm:px-6 sm:pt-10 [&_h1]:outline-none"
				data-testid="write-screen"
				data-stage={stage}
			>
				{stage === "write" &&
					(nothingMissed ? (
						<div data-testid="writing-empty">
							<Heading>Write with the words you miss</Heading>
							<p className="text-pretty mt-4 max-w-xl font-prose text-lg leading-relaxed text-ink-2">
								No words need extra practice right now. Words you miss repeatedly in Review will appear here.
							</p>
							<Link href="/write" className="q-btn primary mt-6">
								<CapLabel>Write your own text</CapLabel>
							</Link>
						</div>
					) : (
						<>
							{mode === "missed" ? (
								<>
									<Heading>Write with the words you miss</Heading>
									<p
										id="write-prompt"
										className="text-pretty mt-3 max-w-xl font-prose text-lg leading-relaxed text-ink-2"
									>
										Use {targets.length === 1 ? "this word" : "these words"} together in a short scene or message, in
										any form.
									</p>
									<ul
										aria-label="Words to use"
										className="mt-6 flex flex-wrap gap-x-6 gap-y-2 border-y border-border py-4 text-xl font-semibold text-foreground"
									>
										{targets.map((target) => (
											<li key={target.slug} lang={language.tag}>
												{target.lemma}
											</li>
										))}
									</ul>
								</>
							) : (
								<>
									<Heading testId="write-prompt-title">{prompt.title}</Heading>
									<p
										id="write-prompt"
										className="text-pretty mt-3 min-h-21 max-w-xl font-prose text-lg leading-7 text-ink-2 sm:min-h-14"
										data-testid="write-prompt"
									>
										{prompt.ask}
									</p>
									<div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1">
										<button
											type="button"
											className="q-btn sec"
											onClick={() => setTurn((n) => n + 1)}
											data-testid="write-other-prompt"
										>
											<RepeatIcon className="q-ico" aria-hidden="true" />
											<CapLabel>Another idea</CapLabel>
										</button>
										{chapterTitle && <span className="text-sm text-ink-3">From “{chapterTitle}”</span>}
									</div>
								</>
							)}
							<form
								className="mt-7"
								onSubmit={(event) => {
									event.preventDefault();
									void read();
								}}
							>
								<label htmlFor="write-text" className="block text-sm font-semibold text-ink-2">
									Your text in {language.english}
								</label>
								<Textarea
									ref={textarea}
									id="write-text"
									value={text}
									onChange={(event) => edit(event.target.value)}
									maxLength={WRITING_MAX_CHARS}
									disabled={busy}
									lang={language.tag}
									spellCheck={false}
									aria-describedby="write-prompt write-note"
									className="mt-2 min-h-60 py-4 text-xl leading-[1.7]"
									data-testid="write-input"
								/>
								<DiacriticBar className="mt-2 px-0 pb-0 sm:justify-start" />
								<div className="mt-4 flex flex-wrap items-center justify-between gap-3">
									<p id="write-note" className="text-pretty min-w-0 flex-1 basis-60 text-xs leading-5 text-ink-3">
										{draftSaved
											? "Nothing is checked while you write. The draft stays on this device."
											: "This browser could not save your draft. Copy it before you leave."}
									</p>
									<button
										type="submit"
										className="q-btn primary ms-auto"
										disabled={busy || !text.trim()}
										data-testid="write-check"
									>
										{busy && <LoaderCircleIcon className="q-ico animate-spin" aria-hidden="true" />}
										<CapLabel>I am done, read it</CapLabel>
									</button>
								</div>
								<p role="alert" className="text-pretty mt-3 min-h-6 text-sm leading-6 text-miss">
									{error}
								</p>
							</form>
						</>
					))}

				{stage === "read" && check && (
					<>
						<Heading testId="write-verdict">
							{slips.length === 0
								? "Nothing stood out"
								: open === 0
									? "That was the last spot"
									: `${open} ${open === 1 ? "spot" : "spots"} to look at`}
						</Heading>
						<p className="text-pretty mt-3 max-w-xl text-sm leading-relaxed text-ink-3">
							{check.hasDictionary
								? "Checked on this device: spelling, marks on letters, and the forms Lanna has rules for. It cannot judge meaning or style, and it can miss things."
								: "Checked on this device against Lanna’s rules for this language. There is no dictionary here, so spelling was not checked."}
						</p>
						<div className="mt-7">
							<MarkedText
								text={check.text}
								slips={slips}
								progress={progress}
								active={active}
								languageTag={language.tag}
								onPick={(id) => {
									if (progress[id]!.state !== "fixed")
										setProgress((all) => ({ ...all, [id]: { ...all[id]!, state: "open" } }));
									setActive(progress[id]!.state === "fixed" ? null : id);
								}}
							/>
						</div>
						{picked >= 0 && (
							<div className="mt-7">
								<SlipPanel
									key={slips[picked]!.id}
									slip={slips[picked]!}
									progress={progress[slips[picked]!.id]!}
									position={`${picked + 1} of ${slips.length}`}
									languageTag={language.tag}
									onProgress={(next) =>
										setProgress((all) => ({
											...all,
											[slips[picked]!.id]: { ...all[slips[picked]!.id]!, ...next },
										}))
									}
									onTry={(attempt) =>
										send<FixVerdict>("/api/write/try", { text: check.text, slip: slips[picked]!.id, fix: attempt })
									}
									onSettled={() => settle(slips[picked]!.id)}
								/>
							</div>
						)}
						<div className="mt-7 flex flex-wrap items-center justify-end gap-2">
							<button
								type="button"
								className="q-btn sec"
								disabled={busy}
								onClick={() => {
									show("write");
									requestAnimationFrame(() => textarea.current?.focus());
								}}
								data-testid="write-edit"
							>
								<CapLabel>Change the text</CapLabel>
							</button>
							<button
								ref={finishButton}
								type="button"
								className={open === 0 ? "q-btn primary" : "q-btn sec"}
								disabled={busy}
								onClick={() => void finish()}
								data-testid="write-finish"
							>
								{busy && <LoaderCircleIcon className="q-ico animate-spin" aria-hidden="true" />}
								<CapLabel>{open === 0 ? "Save the text" : "Save it as it is"}</CapLabel>
							</button>
						</div>
						{notSaved && (
							<div className="mt-3 flex justify-end">
								<NotSaved onRetry={() => void finish()} busy={busy} />
							</div>
						)}
					</>
				)}

				{stage === "done" && outcome && (
					<WrittenSummary
						outcome={outcome}
						languageTag={language.tag}
						targets={targets}
						feedbackReady={feedbackReady}
						onAgain={again}
					/>
				)}
			</main>
		</div>
	);
}

function Heading({ children, testId }: { children: React.ReactNode; testId?: string }) {
	return (
		<h1
			tabIndex={-1}
			className="text-balance text-3xl font-semibold leading-tight tracking-[-0.025em] text-foreground"
			data-testid={testId}
		>
			{children}
		</h1>
	);
}
