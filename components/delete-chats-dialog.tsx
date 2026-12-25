"use client";

import { useState } from "react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import type { ChatListItem } from "@/src/core";

type DoomedChat = Pick<ChatListItem, "id" | "title">;

interface DeleteChatsDialogProps {
	chats: readonly DoomedChat[];
	onClose: () => void;
	onDeleted: (ids: string[]) => void;
}

async function deleteChat({ id }: DoomedChat): Promise<string | null> {
	try {
		const response = await fetch(`/api/chats/${id}`, { method: "DELETE" });
		if (response.ok) return null;
		const { error } = (await response.json().catch(() => ({}))) as { error?: string };
		return error ?? "The chat could not be deleted.";
	} catch {
		return "Lanna could not be reached.";
	}
}

export function DeleteChatsDialog({ chats, onClose, onDeleted }: DeleteChatsDialogProps) {
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const several = chats.length > 1;

	const run = async () => {
		setBusy(true);
		setError(null);
		const outcomes = await Promise.all(chats.map(async (chat) => ({ id: chat.id, error: await deleteChat(chat) })));
		const deleted = outcomes.filter((outcome) => outcome.error === null).map((outcome) => outcome.id);
		const failures = outcomes.flatMap((outcome) => outcome.error ?? []);
		setBusy(false);
		if (deleted.length > 0) onDeleted(deleted);
		if (failures.length === 0) onClose();
		else setError(several ? `${failures.length} are still here. ${failures[0]}` : failures[0]!);
	};

	return (
		<ConfirmDialog
			testId="delete-chats"
			title={several ? `Delete ${chats.length} chats?` : "Delete this chat?"}
			confirm={busy ? "Deleting…" : error ? "Try again" : "Delete"}
			busy={busy}
			error={error}
			onCancel={onClose}
			onConfirm={() => void run()}
		>
			<ul className="max-h-40 overflow-y-auto text-foreground">
				{chats.map((chat) => (
					<li key={chat.id} className="truncate py-0.5 font-medium">
						{chat.title}
					</li>
				))}
			</ul>
			<p className="mt-3 text-pretty">
				{several
					? "They move to the trash. Open one again by its link"
					: "It moves to the trash. Open it again by its link"}{" "}
				to put it back.
			</p>
		</ConfirmDialog>
	);
}
