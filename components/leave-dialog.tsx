import { useId } from "react";
import { PRIMARY, QUIET } from "@/components/ui/learn-buttons";
import { Modal } from "@/components/ui/modal";

interface LeaveDialogProps {
	task: "lesson" | "exam";
	answered: number;
	total: number;
	onStay: () => void;
	onLeave: () => void;
}

export function LeaveDialog({ task, answered, total, onStay, onLeave }: LeaveDialogProps) {
	const titleId = useId();
	const bodyId = useId();
	return (
		<Modal
			role="alertdialog"
			onClose={onStay}
			labelledBy={titleId}
			describedBy={bodyId}
			testid={`${task}-leave-confirm`}
			className="q-card max-w-sm p-6 text-center"
		>
			<h2 id={titleId} className="font-ui text-xl font-semibold tracking-[-0.018em] text-balance text-foreground">
				Leave this {task}?
			</h2>
			<p id={bodyId} className="mt-2 font-prose text-base leading-relaxed text-pretty text-ink-3">
				You have answered {answered} of {total}. If you leave now,{" "}
				{answered === 1 ? "that answer is" : "those answers are"} dropped and the {task} does not count.
			</p>
			<div className="mt-6 flex flex-col gap-2">
				<button type="button" data-first-focus onClick={onStay} className={PRIMARY} data-testid={`${task}-leave-stay`}>
					Keep going
				</button>
				<button type="button" onClick={onLeave} className={QUIET} data-testid={`${task}-leave-confirm-leave`}>
					Leave
				</button>
			</div>
		</Modal>
	);
}
