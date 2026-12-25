"use client";

import { useRef } from "react";
import { XIcon } from "lucide-react";
import { useBackdropDismiss } from "@/components/backdrop-dismiss";
import { Button } from "@/components/ui/button";
import { Keys } from "@/components/ui/keys";
import { useDialogKeys } from "@/components/ui/use-dialog-keys";
import { keysFor, SHORTCUTS } from "@/src/core";

export function KeyboardCheatSheet({ onClose }: { onClose: () => void }) {
	const panelRef = useRef<HTMLDivElement>(null);
	useDialogKeys(panelRef, onClose);
	return (
		<div
			data-testid="cheat-sheet"
			className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
			{...useBackdropDismiss(onClose)}
		>
			<div
				ref={panelRef}
				role="dialog"
				aria-modal="true"
				aria-labelledby="shortcuts-title"
				className="max-h-full w-full max-w-md overflow-y-auto rounded-2xl bg-card p-6 shadow-2xl"
			>
				<div className="flex items-center justify-between">
					<h2 id="shortcuts-title" className="font-ui text-lg font-semibold text-foreground">
						Keyboard shortcuts
					</h2>
					<Button variant="ghost" size="icon" aria-label="Close" onClick={onClose} className="-me-2 text-ink-3">
						<XIcon className="size-4" />
					</Button>
				</div>
				<dl className="mt-3 flex flex-col">
					{SHORTCUTS.map((shortcut) => (
						<div
							key={shortcut.id}
							className="flex min-h-10 items-center justify-between gap-4 border-t border-border text-sm first:border-t-0"
						>
							<dt className="text-ink-2">{shortcut.label}</dt>
							<dd>
								<Keys keys={keysFor(shortcut.id)} />
							</dd>
						</div>
					))}
				</dl>
			</div>
		</div>
	);
}
