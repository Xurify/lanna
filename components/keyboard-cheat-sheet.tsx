"use client";

import { FormDialog } from "@/components/ui/form-dialog";
import { Keys } from "@/components/ui/keys";
import { keysFor, SHORTCUTS } from "@/src/core";

export function KeyboardCheatSheet({ onClose }: { onClose: () => void }) {
	return (
		<FormDialog title="Keyboard shortcuts" onClose={onClose} testid="cheat-sheet">
			<dl className="flex flex-col">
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
		</FormDialog>
	);
}
