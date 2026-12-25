import { useCallback, useEffect, useState } from "react";
import { notifySettingsSaved } from "@/components/settings-signal";
import type { KeyStatus } from "@/src/core";

async function change(id: string, method: "PUT" | "PATCH" | "DELETE", body?: object): Promise<string | null> {
	try {
		const response = await fetch(`/api/keys/${encodeURIComponent(id)}`, {
			method,
			headers: { "content-type": "application/json" },
			body: body && JSON.stringify(body),
		});
		if (!response.ok) {
			const { error } = (await response.json().catch(() => ({}))) as { error?: string };
			return error ?? `That did not work (error ${response.status}). Try again.`;
		}
	} catch {
		return "Lanna did not answer. Check that it is running, then try again.";
	}
	notifySettingsSaved("keys");
	return null;
}

export function saveKey(id: string, value: string): Promise<string | null> {
	return change(id, "PUT", { value });
}

export function useKeys() {
	const [keys, setKeys] = useState<readonly KeyStatus[] | null>(null);
	const [problems, setProblems] = useState<Readonly<Record<string, string>>>({});

	const load = useCallback(async () => {
		const response = await fetch("/api/keys").catch(() => null);
		const body = response?.ok ? ((await response.json()) as { keys: KeyStatus[] }) : null;
		setKeys((current) => body?.keys ?? current ?? []);
	}, []);
	useEffect(() => void load(), [load]);

	const run = async (id: string, request: Promise<string | null>) => {
		const problem = await request;
		setProblems(({ [id]: _solved, ...others }) => (problem ? { ...others, [id]: problem } : others));
		await load();
		return problem === null;
	};

	return {
		keys,
		problems,
		save: (id: string, value: string) => run(id, saveKey(id, value)),
		remove: (id: string) => run(id, change(id, "DELETE")),
		enable: (id: string, enabled: boolean) => {
			setKeys((current) => current && current.map((key) => (key.id === id ? { ...key, disabled: !enabled } : key)));
			return run(id, change(id, "PATCH", { enabled }));
		},
	};
}
