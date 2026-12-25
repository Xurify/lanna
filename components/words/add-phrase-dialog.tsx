"use client";

import { useState } from "react";
import { FormDialog } from "@/components/ui/form-dialog";
import { useActiveLanguage } from "@/components/speech";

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
	const closeUnlessBusy = () => {
		if (!busy) onClose();
	};
	const save = async () => {
		if (empty || busy) return;
		setBusy(true);
		setFailed(false);
		const saved = await onSave(draft);
		setBusy(false);
		setFailed(!saved);
	};

	const empty = draft.text.trim() === "";
	const field = (key: keyof PhraseDraft) => ({
		value: draft[key],
		onChange: (e: React.ChangeEvent<HTMLInputElement>) => setDraft((d) => ({ ...d, [key]: e.target.value })),
	});

	return (
		<FormDialog
			title="Add a phrase"
			onClose={closeUnlessBusy}
			testid="add-phrase-dialog"
			onSubmit={() => void save()}
			status={
				failed && (
					<p role="alert" className="text-pretty text-miss">
						The phrase was not saved. Try again.
					</p>
				)
			}
			actions={
				<>
					{" "}
					<button type="button" className="q-btn sec" onClick={onClose} disabled={busy}>
						Cancel
					</button>
					<button type="submit" className="q-btn primary" disabled={empty || busy} data-testid="add-phrase-save">
						{busy ? "Saving…" : "Save phrase"}
					</button>
				</>
			}
		>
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
		</FormDialog>
	);
}
