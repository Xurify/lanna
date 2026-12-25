"use client";

import { useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useBackdropDismiss } from "@/components/backdrop-dismiss";
import { Button } from "@/components/ui/button";
import { formDialogBackdrop } from "@/components/ui/form-dialog";
import { useDialogKeys } from "@/components/ui/use-dialog-keys";

interface ConfirmDialogProps {
	title: string;
	children: ReactNode;
	confirm: string;
	cancel?: string;
	busy?: boolean;
	error?: string | null;
	testId: string;
	onCancel: () => void;
	onConfirm: () => void;
}

export function ConfirmDialog(props: ConfirmDialogProps) {
	const { title, children, confirm, cancel = "Cancel", busy = false, error, testId, onCancel, onConfirm } = props;
	const titleId = useId();
	const panelRef = useRef<HTMLDivElement>(null);
	const cancelUnlessBusy = () => {
		if (!busy) onCancel();
	};
	useDialogKeys(panelRef, cancelUnlessBusy);
	return createPortal(
		<div className={formDialogBackdrop} {...useBackdropDismiss(cancelUnlessBusy)}>
			<div
				ref={panelRef}
				role="alertdialog"
				aria-modal="true"
				aria-labelledby={titleId}
				data-testid={testId}
				className="lanna-dialog-in q-card w-full max-w-md p-4 sm:p-6"
			>
				<h2 id={titleId} className="text-lg font-semibold tracking-tight text-foreground">
					{title}
				</h2>
				<div className="mt-2 text-sm leading-relaxed text-ink-2">{children}</div>
				{error && (
					<p role="alert" className="mt-4 rounded-lg bg-miss-soft px-3.5 py-2.5 text-sm text-foreground">
						{error}
					</p>
				)}
				<div data-dialog-actions className="mt-6 flex justify-end gap-2 sm:gap-3">
					<Button type="button" variant="outline" data-first-focus onClick={onCancel} disabled={busy}>
						{cancel}
					</Button>
					<Button
						type="button"
						variant="destructive"
						data-testid={`${testId}-confirm`}
						onClick={onConfirm}
						disabled={busy}
					>
						{confirm}
					</Button>
				</div>
			</div>
		</div>,
		document.body,
	);
}
