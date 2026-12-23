export interface SyncChange {
	target: string;
	source: string | null;
}
export function treeHashes(root: string): Promise<Map<string, string>>;
export function planSync(
	built: ReadonlyMap<string, string>,
	installed: ReadonlyMap<string, string>,
): { write: string[]; remove: string[] };
export function packagingStamp(root: string): string;
export function writeStamp(resources: string, stamp: string): void;
export function fullInstallReason(where: { root: string; resources: string; exe: string }): string | null;
export function stageSync(changes: readonly SyncChange[], resources: string): void;
export function discardStaged(resources: string): void;
export function applySync(changes: readonly SyncChange[], resources: string): { finish: () => void };
