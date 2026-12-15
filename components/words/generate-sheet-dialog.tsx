"use client";

import { useEffect, useRef, useState } from "react";
import { RefreshCwIcon, SparklesIcon, XIcon } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useActiveLanguage } from "@/components/speech";
import {
	belongsToLayoutAccent,
	cheatsheetRowCount,
	CHEATSHEET_TITLE_MAX,
	DRAFT_PROMPT_MAX,
	type Cheatsheet,
	type CheatsheetDraft,
} from "@/src/core";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function GenerateSheetDialog({
	onClose,
	onSaved,
}: {
	onClose: () => void;
	onSaved: (sheet: Cheatsheet) => void;
}) {
	const lang = useActiveLanguage();
	const [prompt, setPrompt] = useState("");
	const [draft, setDraft] = useState<CheatsheetDraft | null>(null);
	const [title, setTitle] = useState("");
	const [change, setChange] = useState("");
	const [busy, setBusy] = useState<"writing" | "saving" | null>(null);
	const [error, setError] = useState<string | null>(null);
	const promptRef = useRef<HTMLTextAreaElement>(null);
	const request = useRef<AbortController | null>(null);

	useEffect(() => {
		promptRef.current?.focus();
		return () => request.current?.abort();
	}, []);

	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (event.key === "Escape") onClose();
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [onClose]);

	const generate = async (again: boolean) => {
		if (!prompt.trim() || busy) return;
		request.current?.abort();
		const controller = new AbortController();
		request.current = controller;
		setBusy("writing");
		setError(null);
		const res = await fetch("/api/cheatsheets/generate", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(
				again && draft ? { prompt, previous: draft.text, change, fresh: true } : { prompt, fresh: draft !== null },
			),
			signal: controller.signal,
		}).catch(() => null);
		if (controller.signal.aborted) return;
		setBusy(null);
		if (!res) return setError("The app did not answer. Try again.");
		const data = (await res.json().catch(() => ({}))) as { draft?: CheatsheetDraft; message?: string };
		if (!res.ok || !data.draft) return setError(data.message ?? "No cheatsheet came back. Try again.");
		setDraft(data.draft);
		setTitle(data.draft.title);
		setChange("");
	};

	const save = async () => {
		if (!draft || busy) return;
		setBusy("saving");
		setError(null);
		const res = await fetch("/api/cheatsheets", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ title: title.trim() || draft.title, text: draft.text }),
		}).catch(() => null);
		setBusy(null);
		if (!res) return setError("The app did not answer. Try again.");
		const data = (await res.json().catch(() => ({}))) as { sheet?: Cheatsheet; message?: string };
		if (!res.ok || !data.sheet) return setError(data.message ?? "The cheatsheet was not saved. Try again.");
		onSaved(data.sheet);
	};

	const submitOnEnter = (event: React.KeyboardEvent, action: () => void) => {
		if (belongsToLayoutAccent(event.nativeEvent)) return;
		if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
			event.preventDefault();
			action();
		}
	};

	const phrases = draft ? cheatsheetRowCount(draft) : 0;

	return (
		<div
			className="lanna-fade fixed inset-0 z-50 flex items-center justify-center bg-background/95 p-4"
			onMouseDown={(event) => event.target === event.currentTarget && onClose()}
		>
			<div
				role="dialog"
				aria-modal="true"
				aria-labelledby="generate-sheet-title"
				className="lanna-menu-in q-card flex max-h-[calc(100dvh-2rem)] w-full max-w-3xl flex-col overflow-hidden"
				data-testid="generate-sheet-dialog"
			>
				<div className="flex items-center justify-between gap-3 px-5 pb-3 pt-5 sm:px-6 sm:pt-6">
					<h2 id="generate-sheet-title" className="truncate font-title text-xl font-semibold text-foreground">
						{draft ? "Keep this cheatsheet?" : "Generate a cheatsheet"}
					</h2>
					<button
						type="button"
						onClick={onClose}
						aria-label="Close"
						className="grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-well hover:text-foreground pointer-coarse:size-11"
					>
						<XIcon className="size-5" />
					</button>
				</div>

				<div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 pb-5 sm:px-6">
					{!draft ? (
						<label className="block">
							<span className="font-ui text-xs font-semibold text-muted-foreground">
								What should the {lang?.english ?? ""} phrases cover?
							</span>
							<Textarea
								ref={promptRef}
								value={prompt}
								onChange={(event) => setPrompt(event.target.value)}
								onKeyDown={(event) => submitOnEnter(event, () => void generate(false))}
								maxLength={DRAFT_PROMPT_MAX}
								placeholder="100 everyday phrases for a beginner, ordering at a café, talking to a doctor…"
								disabled={busy !== null}
								className="mt-1 min-h-32 text-base"
								data-testid="generate-sheet-prompt"
							/>
						</label>
					) : (
						<>
							<label className="block">
								<span className="font-ui text-xs font-semibold text-muted-foreground">Title</span>
								<Input
									value={title}
									onChange={(event) => setTitle(event.target.value)}
									maxLength={CHEATSHEET_TITLE_MAX}
									className="mt-1 h-10"
									data-testid="generate-sheet-title"
								/>
							</label>
							<p className="font-ui text-[13px] text-ink-3">
								{plural(phrases, "phrase")} in {plural(draft.sections.length, "section")}. Written by your Cheap model
								from “{prompt.trim()}” and not checked against the dictionary, so read it before you learn it.
							</p>
							<div className="space-y-5" data-testid="generate-sheet-preview" aria-busy={busy === "writing"}>
								{draft.sections.map((section) => (
									<section key={section.id}>
										<h3 className="q-sh !mb-2">{section.title}</h3>
										<ul className="divide-y divide-border/70 rounded-lg border border-border/70">
											{section.rows.map((row, index) => (
												<li
													key={index}
													className="grid gap-x-4 gap-y-0.5 px-3.5 py-2.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]"
												>
													<span className="min-w-0">
														<span
															lang={lang?.tag}
															className="block font-prose text-[16px] font-semibold text-foreground"
														>
															{row.text}
														</span>
														{row.pron && <span className="block font-ui text-[12.5px] text-ink-3">{row.pron}</span>}
													</span>
													<span className="min-w-0">
														{row.meaning && (
															<span lang="en" className="block font-prose text-[15px] text-ink-2">
																{row.meaning}
															</span>
														)}
														{row.note && <span className="block font-ui text-xs text-ink-3">{row.note}</span>}
													</span>
												</li>
											))}
										</ul>
									</section>
								))}
							</div>
							<label className="block">
								<span className="font-ui text-xs font-semibold text-muted-foreground">
									Anything to change? (optional, used by Try again)
								</span>
								<Input
									value={change}
									onChange={(event) => setChange(event.target.value)}
									onKeyDown={(event) => submitOnEnter(event, () => void generate(true))}
									maxLength={DRAFT_PROMPT_MAX}
									placeholder="Fewer sections, more questions, more polite forms…"
									disabled={busy !== null}
									className="mt-1 h-10"
									data-testid="generate-sheet-change"
								/>
							</label>
						</>
					)}
				</div>

				<div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 px-5 py-3.5 sm:px-6">
					<p className="min-h-5 font-ui text-xs" aria-live="polite" data-testid="generate-sheet-status">
						{error ? (
							<span className="text-miss">{error}</span>
						) : busy === "writing" ? (
							<span className="text-ink-2">Writing the phrases… this takes up to a minute.</span>
						) : null}
					</p>
					<div className="ml-auto flex flex-wrap items-center gap-2 pointer-coarse:[&>.q-btn]:min-h-11">
						{draft ? (
							<>
								<button
									type="button"
									className="q-btn ghost text-miss"
									onClick={onClose}
									disabled={busy === "saving"}
									data-testid="generate-sheet-discard"
								>
									Discard
								</button>
								<button
									type="button"
									className="q-btn sec"
									onClick={() => void generate(true)}
									disabled={busy !== null}
									data-testid="generate-sheet-again"
								>
									<RefreshCwIcon className="size-4" />
									{busy === "writing" ? "Writing…" : "Try again"}
								</button>
								<button
									type="button"
									className="q-btn primary"
									onClick={() => void save()}
									disabled={busy !== null}
									data-testid="generate-sheet-save"
								>
									{busy === "saving" ? "Saving…" : "Save cheatsheet"}
								</button>
							</>
						) : (
							<>
								<button type="button" className="q-btn sec" onClick={onClose}>
									Cancel
								</button>
								<button
									type="button"
									className="q-btn primary"
									onClick={() => void generate(false)}
									disabled={!prompt.trim() || busy !== null}
									data-testid="generate-sheet-go"
								>
									<SparklesIcon className="size-4" />
									{busy === "writing" ? "Writing…" : "Generate"}
								</button>
							</>
						)}
					</div>
				</div>
			</div>
		</div>
	);
}
