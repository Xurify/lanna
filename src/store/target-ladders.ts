import path from "node:path";
import { PATHS } from "../../config.ts";
import type { TargetLadderKind, TargetLadderRecord } from "../core/target-ladder.ts";
import { readJsonCached, writeJsonAtomicCached } from "./file-cache.ts";

interface TargetLaddersFile {
	ladders: Record<string, TargetLadderRecord>;
}

const FILE = () => path.join(PATHS.data, "target-ladders.json");

export function targetLadderKey(kind: TargetLadderKind, targetId: string): string {
	return `${kind}:${targetId}`;
}

function parseTargetLadders(raw: string): TargetLaddersFile {
	const parsed = JSON.parse(raw) as Partial<TargetLaddersFile>;
	return { ladders: parsed.ladders && typeof parsed.ladders === "object" ? parsed.ladders : {} };
}

export const targetLadderStore = {
	read(): TargetLaddersFile {
		const cached = readJsonCached<TargetLaddersFile>(FILE(), parseTargetLadders, () => ({ ladders: {} })).value;
		return { ladders: { ...cached.ladders } };
	},
	write(file: TargetLaddersFile): void {
		const copy: TargetLaddersFile = { ladders: { ...file.ladders } };
		writeJsonAtomicCached(FILE(), JSON.stringify(copy, null, 2), copy);
	},
	get(kind: TargetLadderKind, targetId: string): TargetLadderRecord | undefined {
		return this.read().ladders[targetLadderKey(kind, targetId)];
	},
	put(record: TargetLadderRecord): void {
		const file = this.read();
		file.ladders[record.id] = record;
		this.write(file);
	},
	remove(kind: TargetLadderKind, targetId: string): boolean {
		const file = this.read();
		const key = targetLadderKey(kind, targetId);
		if (!file.ladders[key]) return false;
		delete file.ladders[key];
		this.write(file);
		return true;
	},
};
