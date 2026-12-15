"use client";

import { useEffect } from "react";
import { watchOutbox } from "@/components/lesson/outbox";
import { watchSessions } from "@/components/session-save";

export function OutboxFlush({ langCode }: { langCode: string }) {
	useEffect(() => {
		if (!langCode) return;
		const stopLessons = watchOutbox(() => langCode);
		const stopSessions = watchSessions(() => langCode);
		return () => {
			stopLessons();
			stopSessions();
		};
	}, [langCode]);
	return null;
}
