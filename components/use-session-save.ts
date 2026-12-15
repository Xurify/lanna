"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { onSessionSaved, RefusedError, sendSession, type PendingSession } from "./session-save";

export function useSessionSave<T>(onSaved?: () => void) {
	const [outcome, setOutcome] = useState<T | null>(null);
	const [status, setStatus] = useState<"idle" | "saving" | "failed" | "retrying" | "refused">("idle");
	const active = useRef<{ session: PendingSession; unsubscribe: () => void } | null>(null);

	const detach = useCallback(() => {
		active.current?.unsubscribe();
		active.current = null;
	}, []);
	useEffect(() => detach, [detach]);

	const resetSave = useCallback(() => {
		detach();
		setOutcome(null);
		setStatus("idle");
	}, [detach]);

	const send = useCallback(
		(session: PendingSession) => {
			void sendSession<T>(session).catch((err: unknown) => {
				if (active.current?.session !== session) return;
				if (err instanceof RefusedError) {
					detach();
					setStatus("refused");
				} else setStatus("failed");
			});
		},
		[detach],
	);

	const save = useCallback(
		(session: PendingSession, provisional: T) => {
			detach();
			setOutcome(provisional);
			setStatus("saving");
			const unsubscribe = onSessionSaved(session.id, (saved) => {
				detach();
				setOutcome(saved as T);
				setStatus("idle");
				onSaved?.();
			});
			active.current = { session, unsubscribe };
			send(session);
		},
		[detach, onSaved, send],
	);

	const retrySave = () => {
		if (!active.current || status !== "failed") return;
		setStatus("retrying");
		send(active.current.session);
	};

	return {
		outcome,
		save,
		resetSave,
		retrySave,
		saving: status === "saving" || status === "retrying",
		saveFailed: status === "failed" || status === "retrying" || status === "refused",
		saveRefused: status === "refused",
	};
}
