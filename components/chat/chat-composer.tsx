import { useState, type ClipboardEvent, type RefObject } from "react";
import { LoaderCircleIcon } from "lucide-react";
import { Composer } from "@/components/composer";
import { ChatAttachMenu } from "@/components/chat-attach-menu";
import { DraftPdfChips } from "@/components/chat-pdf-button";
import { DraftImageChips, uploadLearnerImage } from "@/components/chat-image-button";
import { DiacriticBar } from "@/components/diacritic-bar";
import { DictationBar } from "@/components/dictation";
import { CapLabel } from "@/components/ui/cap-label";
import { joinDraft, questionOpen, type DraftParts, type LannaViewMessage } from "@/src/core";
import type { SessionKind } from "@/components/session/state";
import type { ChatDictation } from "@/components/chat/use-chat-dictation";
import { VoiceModeButton } from "@/components/chat/voice-mode-button";
import type { VoiceMode } from "@/components/chat/use-voice-mode";

interface ChatComposerProps {
	kind: SessionKind;
	busy: boolean;
	messages: LannaViewMessage[];
	parts: DraftParts;
	applyText: (text: string) => void;
	inputRef: RefObject<HTMLTextAreaElement | null>;
	dictation: ChatDictation;
	voice: VoiceMode;
	canSend: boolean;
	nextReady: boolean;
	onSend: () => void;
	onStop: () => void;
	onNext: () => void;
}

export function ChatComposer({
	kind,
	busy,
	messages,
	parts,
	applyText,
	inputRef,
	dictation,
	voice,
	canSend,
	nextReady,
	onSend,
	onStop,
	onNext,
}: ChatComposerProps) {
	const [uploadingImage, setUploadingImage] = useState(false);
	const [uploadError, setUploadError] = useState<string | null>(null);
	const showAttachments = hasAttachments(parts) || uploadingImage || uploadError !== null;
	return (
		<Composer
			busy={busy}
			value={parts.rest}
			onChange={(value) => applyText(joinDraft(parts.pdfs, value, parts.images))}
			onPaste={(event) =>
				void pasteImages(event, parts, applyText, {
					onStart: () => {
						setUploadError(null);
						setUploadingImage(true);
					},
					onError: (message) => setUploadError(message),
					onFinish: () => setUploadingImage(false),
				})
			}
			attachments={
				showAttachments ? (
					<div className="flex flex-col gap-2">
						{hasAttachments(parts) && <DraftAttachments parts={parts} applyText={applyText} />}
						{uploadingImage && (
							<p role="status" className="flex items-center gap-1.5 px-1 font-ui text-xs text-ink-3">
								<LoaderCircleIcon className="size-3.5 animate-spin" aria-hidden="true" />
								<CapLabel>Uploading image…</CapLabel>
							</p>
						)}
						{uploadError && (
							<div
								role="alert"
								className="flex items-center justify-between gap-2 rounded-lg bg-miss-soft px-3 py-1.5 font-ui text-xs text-miss"
							>
								<span>{uploadError}</span>
								<button
									type="button"
									onClick={() => setUploadError(null)}
									aria-label="Dismiss image upload error"
									className="shrink-0 font-semibold underline underline-offset-2 hover:text-foreground"
								>
									Dismiss
								</button>
							</div>
						)}
					</div>
				) : undefined
			}
			inputRef={inputRef}
			onSend={onSend}
			onStop={onStop}
			canSend={canSend}
			onEscape={dictation.active ? dictation.cancel : undefined}
			nextProblem={nextReady}
			onNext={onNext}
			placeholder={composerPlaceholder({ kind, busy, nextReady, messages })}
			toolbar={
				kind === "chat" ? (
					<ChatToolbar parts={parts} applyText={applyText} dictation={dictation} voice={voice} inputRef={inputRef} />
				) : undefined
			}
		/>
	);
}

function hasAttachments(parts: DraftParts): boolean {
	return parts.pdfs.length > 0 || parts.images.length > 0;
}

function composerPlaceholder({
	kind,
	busy,
	nextReady,
	messages,
}: {
	kind: SessionKind;
	busy: boolean;
	nextReady: boolean;
	messages: LannaViewMessage[];
}): string | undefined {
	if (nextReady) return "Ask anything, or press Enter for the next one.";
	if (kind !== "chat") return undefined;
	if (busy) return "Write ahead while the tutor writes";
	return questionOpen(messages) ? "Write your answer" : "Ask something else";
}

async function pasteImages(
	event: ClipboardEvent<HTMLTextAreaElement>,
	parts: DraftParts,
	applyText: (text: string) => void,
	callbacks: { onStart: () => void; onError: (message: string) => void; onFinish: () => void },
): Promise<void> {
	const items = event.clipboardData?.items;
	if (!items) return;
	const imageFiles = Array.from(items)
		.filter((item) => item.type.startsWith("image/"))
		.map((item) => item.getAsFile())
		.filter((file): file is File => file !== null);
	if (imageFiles.length === 0) return;
	event.preventDefault();
	callbacks.onStart();
	try {
		let nextImages = parts.images;
		for (const file of imageFiles) {
			const image = await uploadLearnerImage(file);
			nextImages = [...nextImages, image];
		}
		applyText(joinDraft(parts.pdfs, parts.rest, nextImages));
	} catch (failure) {
		callbacks.onError(failure instanceof Error ? failure.message : "The image could not be uploaded.");
	} finally {
		callbacks.onFinish();
	}
}

function DraftAttachments({ parts, applyText }: { parts: DraftParts; applyText: (text: string) => void }) {
	return (
		<div className="flex flex-col gap-2">
			<DraftPdfChips
				pdfs={parts.pdfs}
				onRemove={(pdf) =>
					applyText(
						joinDraft(
							parts.pdfs.filter((attached) => attached !== pdf),
							parts.rest,
							parts.images,
						),
					)
				}
			/>
			<DraftImageChips
				images={parts.images}
				onRemove={(image) =>
					applyText(
						joinDraft(
							parts.pdfs,
							parts.rest,
							parts.images.filter((attached) => attached !== image),
						),
					)
				}
			/>
		</div>
	);
}

function ChatToolbar({
	parts,
	applyText,
	dictation,
	voice,
	inputRef,
}: {
	parts: DraftParts;
	applyText: (text: string) => void;
	dictation: ChatDictation;
	voice: VoiceMode;
	inputRef: RefObject<HTMLTextAreaElement | null>;
}) {
	return (
		<>
			<VoiceModeButton voice={voice} answerByVoice={!dictation.needsSetup} compact />
			<DictationBar dictation={dictation} compact />
			<ChatAttachMenu
				compact
				onPdfAttached={(pdf) => {
					applyText(joinDraft([...parts.pdfs, pdf], parts.rest, parts.images));
					inputRef.current?.focus();
				}}
				onImageAttached={(image) => {
					applyText(joinDraft(parts.pdfs, parts.rest, [...parts.images, image]));
					inputRef.current?.focus();
				}}
			/>
			<DiacriticBar className="min-w-0 flex-1 px-0 pb-0 sm:justify-start" />
		</>
	);
}
