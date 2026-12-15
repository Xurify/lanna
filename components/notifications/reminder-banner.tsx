"use client";

import { useEffect } from "react";
import { BellIcon, SparklesIcon, XIcon, ArrowRightIcon } from "lucide-react";
import { nudgeTarget, type ScheduledNudge } from "@/src/core";
import { CountryFlag } from "@/components/ui/country-flag";
import { openNudge } from "./notification-store.ts";

export function ReminderBanner({
	initialNudge: activeNudge,
	onDismiss,
}: {
	initialNudge: ScheduledNudge;
	onDismiss: () => void;
}) {
	useEffect(() => {
		const timer = setTimeout(onDismiss, 10000);
		return () => clearTimeout(timer);
	}, [activeNudge, onDismiss]);

	const isSmart = activeNudge.source === "smart_trend";
	const isUrgent = activeNudge.urgent;

	const handleAction = () => {
		onDismiss();
		openNudge(activeNudge);
	};

	return (
		<aside
			role="status"
			aria-live="polite"
			className="lanna-toast-top-in fixed top-4 right-4 z-50 flex max-w-sm items-start gap-3 rounded-xl border border-border bg-card p-4 shadow-raise-hi"
		>
			<div
				className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
					isUrgent ? "bg-teal-wash text-teal-2" : isSmart ? "bg-well text-ink-2" : "bg-primary/10 text-primary"
				}`}
			>
				{isSmart ? <SparklesIcon className="h-4 w-4" /> : <BellIcon className="h-4 w-4" />}
			</div>

			<div className="min-w-0 flex-1">
				<div className="flex items-center justify-between gap-2">
					<div className="flex items-center gap-1.5 min-w-0">
						{activeNudge.languageId && (
							<CountryFlag lang={activeNudge.languageId} className="h-3 w-[18px] rounded-[2px]" />
						)}
						<h3 className="text-sm font-medium text-foreground truncate">{activeNudge.title}</h3>
					</div>
					<button
						type="button"
						onClick={onDismiss}
						className="rounded p-0.5 text-muted-foreground transition-colors hover:text-foreground"
						aria-label="Dismiss notification"
					>
						<XIcon className="h-3.5 w-3.5" />
					</button>
				</div>
				<p className="mt-1 text-xs text-muted-foreground leading-relaxed">{activeNudge.message}</p>
				{activeNudge.taskTitle && nudgeTarget(activeNudge) && (
					<div className="mt-2.5">
						<button
							type="button"
							onClick={handleAction}
							className="lanna-press inline-flex items-center gap-1.5 rounded-md bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary hover:bg-primary/20 transition-colors"
						>
							<span>Start {activeNudge.taskTitle}</span>
							<ArrowRightIcon className="h-3 w-3" />
						</button>
					</div>
				)}
			</div>
		</aside>
	);
}
