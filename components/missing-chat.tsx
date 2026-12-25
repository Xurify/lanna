"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { BlankPage } from "@/components/blank-page";

export function MissingChat() {
	return (
		<BlankPage
			testid="chat-missing"
			title="There is no chat here"
			line="Nothing is saved at this address. The link may be old, or the chat was removed for good."
		/>
	);
}

export function DeletedChat({ id }: { id: string }) {
	const router = useRouter();
	const [progress, setProgress] = useState<"idle" | "restoring" | "failed">("idle");

	const restore = async () => {
		setProgress("restoring");
		const response = await fetch(`/api/chats/${encodeURIComponent(id)}/restore`, { method: "POST" }).catch(() => null);
		if (response?.ok) router.refresh();
		else setProgress("failed");
	};

	return (
		<BlankPage
			testid="chat-deleted"
			title="You deleted this chat"
			line="It is still in the trash, so you can put it back in your list and carry on."
			problem={progress === "failed" ? "The chat could not be put back. Try again." : undefined}
		>
			<button
				type="button"
				onClick={() => void restore()}
				disabled={progress === "restoring"}
				className="q-btn primary"
			>
				{progress === "restoring" ? "Putting it back…" : "Put it back"}
			</button>
		</BlankPage>
	);
}
