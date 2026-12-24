export interface SyncChange {
	target: string;
	source: string | null;
}
export interface InstallStamp {
	packaging: string;
	deps: string | null;
	assets: string | null;
}
export function treeHashes(root: string): Promise<Map<string, string>>;
export function planSync(
	built: ReadonlyMap<string, string>,
	installed: ReadonlyMap<string, string>,
): { write: string[]; remove: string[] };
export function packagingStamp(root: string): string;
export function depsStamp(root: string): string;
export function assetsStamp(root: string): string;
export function readStamp(resources: string): InstallStamp | null;
export function writeStamp(resources: string, stamp: string | InstallStamp): void;
export function fullInstallReason(where: { root: string; resources: string; exe: string }): string | null;
export function stageSync(changes: readonly SyncChange[], resources: string): void;
export function discardStaged(resources: string): void;
export function applySync(changes: readonly SyncChange[], resources: string): { finish: () => void };
export function pickNextSlot(currentSlot: string | null | undefined): "a" | "b";
export function removeEntryNoFollow(entryPath: string): void;
export function clearSlots(resources: string): void;
export function assertNoSecrets(payloadDir: string): void;
export function syncNextSlot(options: {
	repoRoot: string;
	srcNextDir: string;
	standaloneDir: string;
	destSlotDir: string;
	prevSlotDir?: string | null;
	assetsChanged?: boolean;
}): Promise<{ total: number; copied: number; linkedFromPrev: number; unchangedInDest: number; pruned: number }>;
