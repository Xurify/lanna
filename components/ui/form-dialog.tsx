"use client";

import { useId, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { XIcon } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { cn } from "@/lib/utils";

interface FormDialogProps {
	title: ReactNode;
	onClose: () => void;
	testid: string;
	className?: string;
	bodyClass?: string;
	status?: ReactNode;
	actions?: ReactNode;
	onSubmit?: () => void;
	onKeyDown?: (event: KeyboardEvent<HTMLElement>) => void;
	children: ReactNode;
}

export function FormDialog(props: FormDialogProps) {
	const { title, onClose, testid, className, bodyClass, status, actions, onSubmit, onKeyDown, children } = props;
	const titleId = useId();
	const submit = (event: FormEvent) => {
		event.preventDefault();
		onSubmit?.();
	};
	const Column = onSubmit ? "form" : "div";
	return (
		<Modal
			onClose={onClose}
			labelledBy={titleId}
			testid={testid}
			className={cn("q-card flex flex-col overflow-hidden", className)}
		>
			<Column className="flex min-h-0 flex-1 flex-col" onSubmit={onSubmit ? submit : undefined} onKeyDown={onKeyDown}>
				<header className="flex shrink-0 items-center justify-between gap-3 px-4 py-3 sm:px-6 sm:py-5">
					<h2
						id={titleId}
						className="line-clamp-2 font-title text-lg leading-tight font-semibold text-balance text-foreground [overflow-wrap:anywhere] sm:text-xl"
					>
						{title}
					</h2>
					<CloseButton onClose={onClose} />
				</header>
				<div
					data-testid={`${testid}-body`}
					className={cn(
						"min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-5 [overflow-wrap:anywhere] sm:px-6",
						bodyClass,
					)}
				>
					{children}
				</div>
				{actions && (
					<footer
						data-testid={`${testid}-footer`}
						className="shrink-0 border-t border-[var(--q-line)] px-4 py-3 sm:px-6 sm:py-4"
					>
						{status && (
							<div className="mb-3 max-h-[20dvh] overflow-y-auto text-sm text-ink-2 [overflow-wrap:anywhere] has-[>:only-child:empty]:mb-0">
								{status}
							</div>
						)}
						<div
							data-dialog-actions
							className="flex items-stretch justify-end gap-2 sm:gap-3 [&>button]:h-auto [&>button]:min-h-9 [&>button]:min-w-0 [&>button]:py-1.5 [&>button]:whitespace-normal max-sm:[&>button]:px-3 max-[360px]:[&>button]:px-2"
						>
							{actions}
						</div>
					</footer>
				)}
			</Column>
		</Modal>
	);
}

export function CloseButton({ onClose, className }: { onClose: () => void; className?: string }) {
	return (
		<button
			type="button"
			aria-label="Close"
			onClick={onClose}
			className={cn(
				"grid size-8 shrink-0 place-items-center rounded-md text-ink-2 outline-none transition-colors hover:bg-well hover:text-foreground focus-visible:ring-2 focus-visible:ring-teal pointer-coarse:size-11",
				className,
			)}
		>
			<XIcon className="size-5" />
		</button>
	);
}
