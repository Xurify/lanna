"use client";

/**
 * Switching, removing and adding target languages, shared by the sidebar's
 * language menu and Settings → Learning, so both ask the same questions and
 * restart the same way (components/switch-language.ts).
 */

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { CountryFlag } from "@/components/ui/country-flag";
import { useBackdropDismiss } from "@/components/backdrop-dismiss";
import { landingAfterSwitch, switchLanguage } from "@/components/switch-language";
import { belongsToLayoutAccent } from "@/src/core";

const AddLanguageDialog = dynamic(
	() => import("@/components/add-language-dialog").then((module) => module.AddLanguageDialog),
	{ ssr: false },
);

export interface ProfileEntry {
	id: string;
	tag: string;
	endonym: string;
	english: string;
	lexicon: boolean;
	seed?: boolean;
	removable?: boolean;
}

export interface ProfileInfo {
	active: string;
	profiles: ProfileEntry[];
}

export function useLanguageActions({
	profile,
	onChanged,
}: {
	profile: ProfileInfo | null;
	onChanged: (next?: ProfileInfo) => void;
}) {
	const [removing, setRemoving] = useState<ProfileEntry | null>(null);
	// The language the Add dialog opens on, or true for none.
	const [adding, setAdding] = useState<string | boolean>(false);
	const [note, setNote] = useState<string | null>(null);
	const [switching, setSwitching] = useState<string | null>(null);

	/** Pick a language: it runs at once and the page loads again in it. */
	const choose = async (id: string) => {
		if (!profile || id === profile.active || switching) return;
		const entry = profile.profiles.find((p) => p.id === id);
		if (!entry) return;
		setNote(null);
		setSwitching(id);
		try {
			await switchLanguage(id, entry.english, landingAfterSwitch(window.location.pathname));
		} catch (err) {
			setNote(err instanceof Error ? err.message : `Couldn't switch to ${entry.english}. Try again.`);
			setSwitching(null);
		}
	};

	const dialogs = (
		<>
			{removing && (
				<RemoveDialog
					entry={removing}
					onCancel={() => setRemoving(null)}
					onRemoved={() => {
						setRemoving(null);
						onChanged();
					}}
				/>
			)}
			{adding && (
				<AddLanguageDialog
					initial={typeof adding === "string" ? adding : undefined}
					onClose={() => setAdding(false)}
					onStarted={() => {
						setAdding(false);
						onChanged();
					}}
				/>
			)}
		</>
	);

	return {
		choose: (id: string) => void choose(id),
		/** The language being switched to while the page reloads. */
		switching,
		askRemove: (entry: ProfileEntry) => {
			setNote(null);
			setRemoving(entry);
		},
		openAdd: (id?: string) => setAdding(id ?? true),
		note,
		dialogs,
	};
}

function RemoveDialog({
	entry,
	onCancel,
	onRemoved,
}: {
	entry: ProfileEntry;
	onCancel: () => void;
	onRemoved: () => void;
}) {
	const [error, setError] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);
	const remove = async () => {
		setBusy(true);
		setError(null);
		const res = await fetch("/api/languages", {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ action: "remove", id: entry.id }),
		}).catch(() => null);
		if (!res?.ok) {
			const body = (await res?.json().catch(() => null)) as { message?: string } | null;
			setError(body?.message ?? `Couldn't remove ${entry.english}. Try again.`);
			setBusy(false);
			return;
		}
		onRemoved();
	};
	return (
		<ConfirmDialog
			testid="profile-remove-confirm"
			confirmTestid="profile-remove-confirm-button"
			title={`Remove ${entry.english}?`}
			flag={entry.id}
			lead="It leaves your list of languages."
			body={`Any words downloaded for it are deleted. Your ${entry.english} progress stays: add ${entry.english} again and you pick up where you were.`}
			error={error}
			confirm={`Remove ${entry.english}`}
			destructive
			busy={busy}
			onConfirm={() => void remove()}
			onCancel={onCancel}
		/>
	);
}

function ConfirmDialog({
	testid,
	confirmTestid,
	title,
	flag,
	lead,
	body,
	error,
	confirm,
	destructive,
	busy,
	onConfirm,
	onCancel,
}: {
	testid: string;
	confirmTestid: string;
	title: string;
	flag: string;
	lead: string;
	body: React.ReactNode;
	error?: string | null;
	confirm: string;
	destructive?: boolean;
	busy?: boolean;
	onConfirm: () => void;
	onCancel: () => void;
}) {
	const dismiss = useBackdropDismiss(onCancel);
	const confirmRef = useRef<HTMLButtonElement>(null);
	const cancelRef = useRef(onCancel);
	cancelRef.current = onCancel;

	useEffect(() => {
		const previous = document.activeElement as HTMLElement | null;
		confirmRef.current?.focus();
		// Capture phase: the Settings dialog under this one closes on Escape too, and one Escape should close only this.
		const onKey = (event: KeyboardEvent) => {
			if (belongsToLayoutAccent(event) || event.key !== "Escape") return;
			event.preventDefault();
			event.stopImmediatePropagation();
			cancelRef.current();
		};
		document.addEventListener("keydown", onKey, true);
		return () => {
			document.removeEventListener("keydown", onKey, true);
			if (previous?.isConnected) previous.focus();
		};
	}, []);

	if (typeof document === "undefined") return null;
	return createPortal(
		<div className="lanna-fade fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4" {...dismiss}>
			<div
				role="alertdialog"
				aria-modal="true"
				aria-labelledby={`${testid}-title`}
				data-testid={testid}
				onClick={(e) => e.stopPropagation()}
				className="lanna-dialog-in flex w-[28rem] max-w-full flex-col gap-4 rounded-xl bg-card p-6 shadow-raise-hi"
			>
				<div className="flex items-center gap-3">
					<div className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent/40">
						<CountryFlag lang={flag} className="h-[20px] w-[30px] rounded-[4px]" />
					</div>
					<div className="min-w-0 flex-1">
						<h3 id={`${testid}-title`} className="text-base font-semibold text-foreground">
							{title}
						</h3>
						<p className="text-sm text-muted-foreground">{lead}</p>
					</div>
				</div>
				<p className="text-sm leading-relaxed text-muted-foreground">{body}</p>
				{error && (
					<p className="rounded-lg bg-miss-soft px-3.5 py-2.5 text-sm text-foreground" role="alert">
						{error}
					</p>
				)}
				<div className="flex flex-wrap items-center justify-end gap-3 pt-2">
					<Button type="button" variant="outline" size="sm" onClick={onCancel}>
						Cancel
					</Button>
					<Button
						ref={confirmRef}
						type="button"
						variant={destructive ? "destructive" : "default"}
						size="sm"
						data-testid={confirmTestid}
						disabled={busy}
						onClick={onConfirm}
					>
						{confirm}
					</Button>
				</div>
			</div>
		</div>,
		document.body,
	);
}
