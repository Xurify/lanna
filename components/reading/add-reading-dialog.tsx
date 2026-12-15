"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
	FormDialogHeader,
	FormDialogFooter,
	formDialogBackdrop,
	formDialogBody,
	formDialogPanel,
} from "@/components/ui/form-dialog";
import { cn } from "@/lib/utils";
import { Textarea } from "@/components/ui/textarea";
import { useBackdropDismiss } from "@/components/backdrop-dismiss";
import { useActiveLanguage } from "@/components/speech";
import { belongsToLayoutAccent, MAX_LINKS_PER_ADD, READING_DIFFICULTIES, type ReadingDifficulty } from "@/src/core";

export interface ReadingDraft {
	value: string;
	title: string;
	difficulty: ReadingDifficulty;
}

export const EMPTY_READING_DRAFT: ReadingDraft = { value: "", title: "", difficulty: "level" };

const SINGLE_LINK = /^https?:\/\/\S+$/i;

export function linksIn(value: string): string[] {
	const lines = value
		.split(/\s*\n\s*/)
		.map((line) => line.trim())
		.filter(Boolean);
	return lines.length > 0 && lines.every((line) => SINGLE_LINK.test(line)) ? [...new Set(lines)] : [];
}

export function difficultyInfo(difficulty: ReadingDifficulty, language: string): { label: string; line: string } {
	if (difficulty === "harder")
		return {
			label: "A step up",
			line: `Longer sentences and more new words in ${language}.`,
		};
	if (difficulty === "full")
		return {
			label: "Not simplified",
			line: `Natural ${language} with no simplification of words or sentences.`,
		};
	return {
		label: "My level",
		line: `Short sections in ${language} using mostly words you know.`,
	};
}

export function AddReadingDialog({
	initial,
	error,
	onClose,
	onSubmit,
}: {
	initial: ReadingDraft;
	error: string | null;
	onClose: () => void;
	onSubmit: (draft: ReadingDraft) => void;
}) {
	const language = useActiveLanguage()?.english ?? "the language you are learning";
	const [draft, setDraft] = useState<ReadingDraft>(initial);
	const dismiss = useBackdropDismiss(onClose);
	const links = linksIn(draft.value);
	const empty = draft.value.trim() === "";
	const tooManyLinks = links.length > MAX_LINKS_PER_ADD;

	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (belongsToLayoutAccent(event) || event.key !== "Escape") return;
			event.preventDefault();
			event.stopImmediatePropagation();
			onClose();
		};
		document.addEventListener("keydown", onKey, true);
		return () => document.removeEventListener("keydown", onKey, true);
	}, [onClose]);

	return createPortal(
		<div className={formDialogBackdrop} {...dismiss}>
			<form
				role="dialog"
				aria-modal="true"
				aria-labelledby="add-reading-title"
				data-testid="add-reading-dialog"
				className={cn(formDialogPanel, "max-w-lg")}
				onSubmit={(e) => {
					e.preventDefault();
					if (!empty && !tooManyLinks) onSubmit(draft);
				}}
			>
				<FormDialogHeader id="add-reading-title" onClose={onClose}>
					Add a text
				</FormDialogHeader>
				<div className={formDialogBody}>
					<label htmlFor="add-reading-input" className="block text-sm font-[550] text-ink-2">
						Link or text
					</label>
					<Textarea
						id="add-reading-input"
						value={draft.value}
						onChange={(e) => setDraft({ ...draft, value: e.target.value })}
						placeholder="Paste text or one link per line"
						rows={2}
						autoFocus
						className="mt-2 field-sizing-content max-h-48 min-h-16 resize-none px-3 py-2.5 font-ui text-base leading-snug sm:text-[15px]"
						data-testid="add-reading-input"
					/>

					{links.length > 1 && (
						<p className="mt-2 text-[13px] leading-relaxed text-ink-3" data-testid="add-reading-links">
							{tooManyLinks
								? `That is ${links.length} links. Add at most ${MAX_LINKS_PER_ADD} at a time.`
								: `Each of the ${links.length} links gets its own book on your shelf.`}
						</p>
					)}

					{links.length === 0 && !empty && (
						<>
							<label htmlFor="add-reading-name" className="mt-4 block text-sm font-[550] text-ink-2">
								Title (optional)
							</label>
							<input
								id="add-reading-name"
								type="text"
								value={draft.title}
								onChange={(e) => setDraft({ ...draft, title: e.target.value })}
								className="q-field mt-2 h-11 w-full px-3 text-base sm:text-[15px]"
								data-testid="add-reading-name"
							/>
						</>
					)}

					<p id="add-reading-difficulty" className="mt-5 text-sm font-[550] text-ink-2">
						Reading level
					</p>
					<div
						className="q-segc mt-2 grid grid-cols-3 [&>button]:px-1"
						role="radiogroup"
						aria-labelledby="add-reading-difficulty"
					>
						{READING_DIFFICULTIES.map((difficulty) => (
							<button
								key={difficulty}
								type="button"
								role="radio"
								aria-checked={draft.difficulty === difficulty}
								className={cn(draft.difficulty === difficulty && "on")}
								onClick={() => setDraft({ ...draft, difficulty })}
								data-testid={`add-reading-${difficulty}`}
							>
								{difficulty === "full" ? "Full text" : difficultyInfo(difficulty, language).label}
							</button>
						))}
					</div>
					<p className="mt-2 text-[13px] leading-5 text-ink-2 max-sm:min-h-10" aria-live="polite">
						{difficultyInfo(draft.difficulty, language).line}
					</p>
				</div>
				<FormDialogFooter
					status={
						error && (
							<p role="alert" className="text-miss" data-testid="add-reading-error">
								{error}
							</p>
						)
					}
				>
					<button type="button" onClick={onClose} className="q-btn sec">
						Cancel
					</button>
					<button
						type="submit"
						disabled={empty || tooManyLinks}
						className="q-btn primary"
						data-testid="add-reading-submit"
					>
						{links.length > 1 ? `Add ${links.length} texts` : "Add to shelf"}
					</button>
				</FormDialogFooter>
			</form>
		</div>,
		document.body,
	);
}
