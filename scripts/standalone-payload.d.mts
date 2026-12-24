export const KEEP_AT_ROOT: Set<string>;

export function curateStandalone(standalone: string): string[];

export function compressStandaloneCurriculum(
	standalone: string,
	options?: { cacheDir?: string },
): {
	freedBytes: number;
	lexiconUnpackedBytes: Map<string, number>;
	lexiconPayloads: Map<string, Buffer>;
};

export function removeDanglingLinks(directory: string): string[];

export function pruneStandalonePayload(standalone: string): {
	danglingLinks: string[];
	nextBuildFreed: number;
	nodeModulesFreed: number;
	srcFreed: number;
	scriptsFreed: number;
	claudeFreed: number;
	skillsFreed: number;
	totalFreed: number;
};
