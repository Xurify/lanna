import fs from "node:fs";
import path from "node:path";
import { PATHS } from "../../config.ts";
import type { TargetLadderKind, TargetLadderRecord } from "../core/target-ladder.ts";

interface TargetLaddersFile {
	ladders: Record<string, TargetLadderRecord>;
}

const FILE = () => path.join(PATHS.data, "target-ladders.json");

export function targetLadderKey(kind: TargetLadderKind, targetId: string): string {
	return `${kind}:${targetId}`;
}

export const targetLadderStore = {
	read(): TargetLaddersFile {
		try {
			const raw = JSON.parse(fs.readFileSync(FILE(), "utf-8")) as Partial<TargetLaddersFile>;
			return {
				ladders: raw.ladders && typeof raw.ladders === "object" ? raw.ladders : {},
			};
		} catch {
			return { ladders: {} };
		}
	},
	write(file: TargetLaddersFile): void {
		const target = FILE();
		fs.mkdirSync(path.dirname(target), { recursive: true });
		const tmp = `${target}.${process.pid}.tmp`;
		fs.writeFileSync(tmp, JSON.stringify(file, null, 2), "utf-8");
		fs.renameSync(tmp, target);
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
