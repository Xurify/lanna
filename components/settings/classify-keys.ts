import { AUTH_KEYS, type AuthKeyStatus } from "@/src/core";

export interface ProviderKeyInfo {
	id: string;
	envVar: string;
	label: string;
}

const TOOL_IDS = AUTH_KEYS.map((key) => key.id) as readonly string[];

export function classifyKeys(
	statuses: readonly AuthKeyStatus[],
	providers: readonly ProviderKeyInfo[] | undefined,
): {
	providerRows: AuthKeyStatus[];
	toolRows: AuthKeyStatus[];
	unknownRows: AuthKeyStatus[];
	addable: ProviderKeyInfo[];
} {
	const byId = new Map(statuses.map((status) => [status.id, status]));
	const isTool = (id: string) => TOOL_IDS.includes(id);
	const providerEnv = new Set((providers ?? []).map((provider) => provider.envVar));
	const synth = (id: string): AuthKeyStatus => ({
		id,
		info: null,
		present: false,
		masked: null,
		source: "none",
		shadowedByEnv: false,
	});
	const providerRows: AuthKeyStatus[] = [];
	const unknownRows: AuthKeyStatus[] = [];
	for (const status of statuses) {
		if (isTool(status.id)) continue;
		if (providerEnv.has(status.id) || (!status.info && providers === undefined)) providerRows.push(status);
		else if (!status.info) unknownRows.push(status);
		else providerRows.push(status);
	}
	return {
		providerRows,
		toolRows: TOOL_IDS.map((id) => byId.get(id) ?? synth(id)),
		unknownRows,
		addable: (providers ?? []).filter((provider) => !byId.has(provider.envVar)),
	};
}
