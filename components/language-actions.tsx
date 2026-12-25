"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { landingAfterSwitch, switchLanguage } from "@/components/switch-language";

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
	const [adding, setAdding] = useState<string | boolean>(false);
	const [note, setNote] = useState<string | null>(null);
	const [switching, setSwitching] = useState<string | null>(null);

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
			testId="profile-remove"
			title={`Remove ${entry.english}?`}
			error={error}
			confirm={`Remove ${entry.english}`}
			busy={busy}
			onConfirm={() => void remove()}
			onCancel={onCancel}
		>
			It leaves your list of languages, and any words downloaded for it are deleted. Your {entry.english} progress
			stays: add {entry.english} again and you pick up where you were.
		</ConfirmDialog>
	);
}
