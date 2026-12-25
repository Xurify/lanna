"use client";

import { useEffect, useState } from "react";

export interface UpdateState {
	status: "idle" | "checking" | "downloading" | "up-to-date" | "downloaded" | "error" | "disabled";
	version: string | null;
	revision: number;
}

export function useDesktopUpdate(): { update: UpdateState | null; unreachable: boolean } {
	const [update, setUpdate] = useState<UpdateState | null>(null);
	const [unreachable, setUnreachable] = useState(false);
	useEffect(() => {
		const accept = (next: UpdateState) =>
			setUpdate((current) => (current && current.revision > next.revision ? current : next));
		const stopListening = window.lanna?.onUpdateStatus?.(accept);
		window.lanna
			?.getUpdateState?.()
			.then(accept)
			.catch(() => setUnreachable(true));
		return stopListening;
	}, []);
	return { update, unreachable: unreachable && update === null };
}
