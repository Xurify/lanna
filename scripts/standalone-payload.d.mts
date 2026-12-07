export const KEEP_AT_ROOT: Set<string>;

export function curateStandalone(standalone: string): string[];

export function compressStandaloneCurriculum(standalone: string): {
	freedBytes: number;
	lexiconUnpackedBytes: Map<string, number>;
};

export function pruneStandalonePayload(standalone: string): {
	nextBuildFreed: number;
	nodeModulesFreed: number;
	srcFreed: number;
	scriptsFreed: number;
	claudeFreed: number;
	skillsFreed: number;
	totalFreed: number;
};
