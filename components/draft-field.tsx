import { useState, type ClipboardEvent, type RefObject } from "react";
import { LoaderCircleIcon } from "lucide-react";
import { DraftImageChips, uploadLearnerImage } from "@/components/chat-image-button";
import { DraftPdfChips } from "@/components/chat-pdf-button";
import { CapLabel } from "@/components/ui/cap-label";
import type { Dictation } from "@/components/use-dictation";
import { cn } from "@/lib/utils";
import { belongsToLayoutAccent, joinDraft, type AttachedImage, type DraftParts } from "@/src/core";

type PasteState = { state: "idle" } | { state: "uploading" } | { state: "failed"; message: string };

interface DraftFieldInput {
	draft: DraftParts;
	onDraft: (text: string) => void;
	inputRef: RefObject<HTMLTextAreaElement | null>;
}

export function useDraftField({ draft, onDraft, inputRef }: DraftFieldInput) {
	const [paste, setPaste] = useState<PasteState>({ state: "idle" });
	const change = (parts: Partial<DraftParts>) => {
		const next = { ...draft, ...parts };
		onDraft(joinDraft(next.pdfs, next.rest, next.images));
	};
	const attach = (parts: Partial<DraftParts>) => {
		change(parts);
		inputRef.current?.focus();
	};
	const pasteImages = async (event: ClipboardEvent) => {
		const images = [...event.clipboardData.files].filter((file) => file.type.startsWith("image/"));
		if (images.length === 0) return;
		event.preventDefault();
		setPaste({ state: "uploading" });
		try {
			const uploaded: AttachedImage[] = [];
			for (const image of images) uploaded.push(await uploadLearnerImage(image));
			change({ images: [...draft.images, ...uploaded] });
			setPaste({ state: "idle" });
		} catch (failure) {
			const message = failure instanceof Error ? failure.message : "The image could not be uploaded.";
			setPaste({ state: "failed", message });
		}
	};
	return {
		draft,
		inputRef,
		change,
		pasteImages,
		paste,
		forgetPaste: () => setPaste({ state: "idle" }),
		attachMenu: {
			onPdfAttached: (pdf: DraftParts["pdfs"][number]) => attach({ pdfs: [...draft.pdfs, pdf] }),
			onImageAttached: (image: AttachedImage) => attach({ images: [...draft.images, image] }),
		},
	};
}

interface DraftFieldProps {
	field: ReturnType<typeof useDraftField>;
	dictation: Pick<Dictation, "active" | "cancel" | "problem" | "forgetProblem">;
	onSend: () => void;
	label: string;
	placeholder: string;
	attachmentsClass: string;
	className: string;
}

export function DraftField(props: DraftFieldProps) {
	const { field, dictation, onSend, label, placeholder, attachmentsClass, className } = props;
	const { draft, change } = field;
	const attached = draft.pdfs.length + draft.images.length > 0;
	const notices = field.paste.state !== "idle" || dictation.problem !== null;
	return (
		<>
			{(attached || notices) && (
				<div className={cn("flex flex-col gap-2", attachmentsClass)}>
					<DraftPdfChips
						pdfs={draft.pdfs}
						onRemove={(pdf) => change({ pdfs: draft.pdfs.filter((attached) => attached !== pdf) })}
					/>
					<DraftImageChips
						images={draft.images}
						onRemove={(image) => change({ images: draft.images.filter((attached) => attached !== image) })}
					/>
					{field.paste.state === "uploading" && <UploadingImage />}
					{field.paste.state === "failed" && <Problem text={field.paste.message} onDismiss={field.forgetPaste} />}
					{dictation.problem && <Problem text={dictation.problem} onDismiss={dictation.forgetProblem} />}
				</div>
			)}
			<textarea
				ref={field.inputRef}
				value={draft.rest}
				onChange={(event) => change({ rest: event.target.value })}
				onPaste={(event) => void field.pasteImages(event)}
				onKeyDown={(event) => {
					if (belongsToLayoutAccent(event.nativeEvent)) return;
					if (event.key === "Escape" && dictation.active) {
						event.preventDefault();
						event.stopPropagation();
						dictation.cancel();
					}
					if (event.key === "Enter" && !event.shiftKey) {
						event.preventDefault();
						onSend();
					}
				}}
				aria-label={label}
				placeholder={placeholder}
				rows={1}
				className={cn("field-sizing-content block w-full resize-none bg-transparent outline-none", className)}
			/>
		</>
	);
}

function UploadingImage() {
	return (
		<p role="status" className="flex items-center gap-1.5 font-ui text-xs text-ink-3">
			<LoaderCircleIcon className="size-3.5 animate-spin" aria-hidden="true" />
			<CapLabel>Uploading image…</CapLabel>
		</p>
	);
}

function Problem({ text, onDismiss }: { text: string; onDismiss: () => void }) {
	return (
		<div
			role="alert"
			className="flex items-center justify-between gap-2 rounded-lg bg-miss-soft px-3 py-1.5 font-ui text-xs text-miss"
		>
			<span>{text}</span>
			<button type="button" onClick={onDismiss} className="q-hit shrink-0 font-semibold underline underline-offset-2">
				Dismiss
			</button>
		</div>
	);
}
