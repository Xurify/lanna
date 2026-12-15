import type { ReactNode } from "react";
import { XIcon } from "lucide-react";

export const formDialogBackdrop = "lanna-fade fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4";
export const formDialogPanel = "lanna-dialog-in q-card flex max-h-[calc(100dvh-2rem)] w-full flex-col overflow-hidden";
export const formDialogBody =
	"min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-5 [overflow-wrap:anywhere] sm:px-6";

export function FormDialogHeader({ id, children, onClose }: { id: string; children: ReactNode; onClose: () => void }) {
	return (
		<div className="flex shrink-0 items-center justify-between gap-3 px-4 py-3 sm:px-6 sm:py-5">
			<h2
				id={id}
				className="line-clamp-2 font-title text-lg font-semibold leading-tight text-foreground [overflow-wrap:anywhere] sm:text-xl"
			>
				{children}
			</h2>
			<button
				type="button"
				onClick={onClose}
				aria-label="Close"
				className="grid size-8 shrink-0 place-items-center rounded-md text-ink-2 hover:bg-well hover:text-foreground pointer-coarse:size-11"
			>
				<XIcon className="size-5" />
			</button>
		</div>
	);
}

export function FormDialogFooter({
	children,
	status,
	testId,
}: {
	children: ReactNode;
	status?: ReactNode;
	testId?: string;
}) {
	return (
		<div data-testid={testId} className="shrink-0 px-4 pb-4 sm:px-6 sm:pb-5">
			{status && (
				<div className="mb-3 max-h-[20dvh] overflow-y-auto text-sm text-ink-2 [overflow-wrap:anywhere] has-[>:only-child:empty]:mb-0">
					{status}
				</div>
			)}
			<div
				data-dialog-actions
				className="flex items-stretch justify-end gap-2 sm:gap-3 [&>button]:h-auto [&>button]:min-h-9 [&>button]:min-w-0 [&>button]:whitespace-normal [&>button]:relative [&>button]:py-1.5 pointer-coarse:[&>button]:after:absolute pointer-coarse:[&>button]:after:inset-x-0 pointer-coarse:[&>button]:after:-inset-y-1 pointer-coarse:[&>button]:after:content-[''] max-sm:[&>button]:px-3 max-[360px]:[&>button]:px-2"
			>
				{children}
			</div>
		</div>
	);
}
