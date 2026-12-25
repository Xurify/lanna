"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useBackdropDismiss } from "@/components/backdrop-dismiss";
import { cn } from "@/lib/utils";
import { belongsToLayoutAccent } from "@/src/core";

const TAB_STOPS = "button:enabled, a[href], input:enabled, select:enabled, textarea:enabled, [tabindex='0']";

interface ModalProps {
	onClose: () => void;
	label?: string;
	labelledBy?: string;
	describedBy?: string;
	role?: "dialog" | "alertdialog";
	testid?: string;
	backdropClass?: string;
	className?: string;
	children: ReactNode;
}

export function Modal({
	onClose,
	label,
	labelledBy,
	describedBy,
	role = "dialog",
	testid,
	backdropClass,
	className,
	children,
}: ModalProps) {
	const panelRef = useRef<HTMLDivElement>(null);
	const [opener] = useState(() => document.activeElement);

	useEffect(() => {
		const panel = panelRef.current;
		if (!panel?.contains(document.activeElement)) {
			(panel?.querySelector<HTMLElement>("[data-first-focus]") ?? panel)?.focus({ preventScroll: true });
		}
		return () => {
			if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
		};
	}, [opener]);

	const onKeyDown = (event: KeyboardEvent) => {
		event.stopPropagation();
		if (belongsToLayoutAccent(event.nativeEvent)) return;
		if (event.key === "Escape") {
			event.preventDefault();
			onClose();
		} else if (event.key === "Tab" && panelRef.current?.contains(event.target as Node)) {
			keepTabInside(event, panelRef.current);
		}
	};

	return createPortal(
		<div
			data-testid={testid && `${testid}-backdrop`}
			className={cn("lanna-fade fixed inset-0 z-60 flex items-center justify-center bg-black/60 p-4", backdropClass)}
			onKeyDown={onKeyDown}
			{...useBackdropDismiss(onClose)}
		>
			<div
				ref={panelRef}
				role={role}
				aria-modal="true"
				aria-label={label}
				aria-labelledby={labelledBy}
				aria-describedby={describedBy}
				data-testid={testid}
				tabIndex={-1}
				className={cn("lanna-dialog-in max-h-full w-full max-w-md outline-none", className)}
			>
				{children}
			</div>
		</div>,
		document.body,
	);
}

function keepTabInside(event: KeyboardEvent, panel: HTMLElement) {
	const stops = [...panel.querySelectorAll<HTMLElement>(TAB_STOPS)].filter(
		(stop) => stop.tabIndex >= 0 && stop.checkVisibility(),
	);
	const atStart = document.activeElement === stops[0] || document.activeElement === panel;
	const atEnd = document.activeElement === stops.at(-1);
	if (event.shiftKey ? !atStart : !atEnd) return;
	event.preventDefault();
	(event.shiftKey ? stops.at(-1) : stops[0])?.focus();
}
