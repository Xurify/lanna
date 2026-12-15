"use client";

import { useBackdropDismiss } from "@/components/backdrop-dismiss";
import { bindingForAction, formatBinding, KEYBOARD_ACTIONS } from "@/src/core";

export function KeyboardCheatSheet({ onClose }: { onClose: () => void }) {
	const backdropDismiss = useBackdropDismiss(onClose);
	const scopes = ["global", "chat"] as const;
	const scopeLabels: Record<(typeof scopes)[number], string> = {
		global: "Global",
		chat: "Chat",
	};
	return (
		<div
			data-testid="cheat-sheet"
			className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
			{...backdropDismiss}
		>
			<div
				className="max-h-[80vh] w-full max-w-[36rem] overflow-y-auto rounded-xl border bg-card p-5 shadow-2xl"
				onClick={(event) => event.stopPropagation()}
			>
				<div className="mb-4 flex items-baseline justify-between">
					<span className="text-sm font-medium text-card-foreground">Keyboard shortcuts</span>
					<span className="text-xs text-muted-foreground">Esc to close</span>
				</div>
				{scopes.map((scope) => {
					const actions = KEYBOARD_ACTIONS.filter((action) => action.scope === scope);
					if (actions.length === 0) return null;
					return (
						<div key={scope} className="mb-4">
							<div className="mb-1.5 text-xs text-muted-foreground">{scopeLabels[scope]}</div>
							<div className="flex flex-col gap-1">
								{actions.map((action) => (
									<div key={action.id} className="flex items-center justify-between gap-4 text-sm">
										<span className="text-muted-foreground">{action.label}</span>
										<kbd className="rounded-md border border-border bg-background px-1.5 py-0.5 font-mono text-xs text-card-foreground">
											{formatBinding(bindingForAction(action.id))}
										</kbd>
									</div>
								))}
							</div>
						</div>
					);
				})}
			</div>
		</div>
	);
}
