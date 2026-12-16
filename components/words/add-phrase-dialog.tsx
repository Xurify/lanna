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
import { useBackdropDismiss } from "@/components/backdrop-dismiss";
import { useActiveLanguage } from "@/components/speech";
import { belongsToLayoutAccent } from "@/src/core";

export type PhraseDraft = { text: string; translation: string; context: string };

export function AddPhraseDialog({
	onClose,
	onSave,
}: {
	onClose: () => void;
	onSave: (draft: PhraseDraft) => Promise<boolean>;
}) {
	const language = useActiveLanguage()?.english ?? "the language you are learning";
	const [draft, setDraft] = useState<PhraseDraft>({ text: "", translation: "", context: "" });
	const [busy, setBusy] = useState(false);
	const [failed, setFailed] = useState(false);
	const dismiss = useBackdropDismiss(() => {
		if (!busy) onClose();
	});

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

	const empty = draft.text.trim() === "";
	const field = (key: keyof PhraseDraft) => ({
		value: draft[key],
		onChange: (e: React.ChangeEvent<HTMLInputElement>) => setDraft((d) => ({ ...d, [key]: e.target.value })),
	});

	return createPortal(
		<div className={formDialogBackdrop} {...dismiss}>
			<form
				role="dialog"
				aria-modal="true"
				aria-labelledby="add-phrase-title"
				data-testid="add-phrase-dialog"
				className={formDialogPanel + " max-w-md"}
				onSubmit={(e) => {
					e.preventDefault();
					if (empty || busy) return;
					setBusy(true);
					setFailed(false);
					void onSave(draft).then((saved) => {
						setBusy(false);
						if (!saved) setFailed(true);
					});
				}}
			>
				<FormDialogHeader id="add-phrase-title" onClose={onClose}>
					Add a phrase
				</FormDialogHeader>
				<div className={formDialogBody}>
					<label htmlFor="add-phrase-text" className="mt-4 block text-[13px] font-[550] text-ink-2 first:mt-0">
						Phrase in {language}
					</label>
					<input
						id="add-phrase-text"
						type="text"
						required
						autoFocus
						{...field("text")}
						className="q-field mt-1.5 h-10 w-full px-3 text-[15px]"
					/>

					<label htmlFor="add-phrase-translation" className="mt-4 block text-[13px] font-[550] text-ink-2 first:mt-0">
						English translation <span className="font-normal text-ink-3">(optional)</span>
					</label>
					<input
						id="add-phrase-translation"
						type="text"
						{...field("translation")}
						className="q-field mt-1.5 h-10 w-full px-3 text-[15px]"
					/>

					<label htmlFor="add-phrase-context" className="mt-4 block text-[13px] font-[550] text-ink-2 first:mt-0">
						Context or note <span className="font-normal text-ink-3">(optional)</span>
					</label>
					<input
						id="add-phrase-context"
						type="text"
						placeholder="Where you heard it, or when to use it"
						{...field("context")}
						className="q-field mt-1.5 h-10 w-full px-3 text-[15px]"
					/>
				</div>
				<FormDialogFooter
					status={
						failed && (
							<p role="alert" className="text-miss">
								The phrase was not saved. Try again.
							</p>
						)
					}
				>
					<button type="button" className="q-btn sec" onClick={onClose} disabled={busy}>
						Cancel
					</button>
					<button type="submit" className="q-btn primary" disabled={empty || busy} data-testid="add-phrase-save">
						{busy ? "Saving…" : "Save phrase"}
					</button>
				</FormDialogFooter>
			</form>
		</div>,
		document.body,
	);
}
