import path from "node:path";
import { PATHS } from "../../config.ts";
import type { DatedOutcome } from "../core/dated-scene.ts";
import type { CustomMapping, MilestoneDef } from "../core/milestones.ts";
import type { StoryUsage } from "../core/reading.ts";
import { readJsonCached, writeJsonAtomicCached } from "./file-cache.ts";

export interface CustomMilestoneRecord {
	def: MilestoneDef;
	text: string;
	mapping: CustomMapping;
	model: string;
	usage: StoryUsage;
	createdAt: string;
	removedAt?: string;
	date?: string;
	outcome?: DatedOutcome;
}

interface MilestonesFile {
	custom: CustomMilestoneRecord[];
	hiddenBuiltins?: string[];
}

const FILE = () => path.join(PATHS.data, "milestones.json");

function parseMilestones(raw: string): MilestonesFile {
	const parsed = JSON.parse(raw) as Partial<MilestonesFile>;
	return {
		custom: Array.isArray(parsed.custom) ? parsed.custom : [],
		hiddenBuiltins: Array.isArray(parsed.hiddenBuiltins)
			? parsed.hiddenBuiltins.filter((id) => typeof id === "string")
			: [],
	};
}

export const milestoneStore = {
	readSnapshot(): { file: Readonly<MilestonesFile>; generation: number } {
		const result = readJsonCached<MilestonesFile>(FILE(), parseMilestones, () => ({ custom: [] }));
		return { file: result.value, generation: result.generation };
	},
	read(): MilestonesFile {
		return structuredClone(this.readSnapshot().file);
	},
	write(file: MilestonesFile): void {
		const normalized: MilestonesFile = {
			custom: Array.isArray(file.custom) ? structuredClone(file.custom) : [],
			hiddenBuiltins: Array.isArray(file.hiddenBuiltins) ? [...file.hiddenBuiltins] : [],
		};
		writeJsonAtomicCached(FILE(), JSON.stringify(file, null, 2), normalized);
	},
	active(): CustomMilestoneRecord[] {
		return this.readSnapshot().file.custom.filter((record) => !record.removedAt);
	},
	find(id: string): CustomMilestoneRecord | undefined {
		return this.readSnapshot().file.custom.find((record) => record.def.id === id);
	},
	upsert(record: CustomMilestoneRecord): void {
		const file = this.read();
		const index = file.custom.findIndex((existing) => existing.def.id === record.def.id);
		if (index >= 0) file.custom[index] = { ...file.custom[index]!, removedAt: undefined };
		else file.custom.push(record);
		this.write(file);
	},
	remove(id: string, now = new Date()): boolean {
		const file = this.read();
		const record = file.custom.find((existing) => existing.def.id === id && !existing.removedAt);
		if (!record) return false;
		record.removedAt = now.toISOString();
		this.write(file);
		return true;
	},
	setBuiltinHidden(id: string, hidden: boolean): void {
		const file = this.read();
		const ids = new Set(file.hiddenBuiltins);
		if (hidden) ids.add(id);
		else ids.delete(id);
		file.hiddenBuiltins = [...ids];
		this.write(file);
	},
	restore(id: string): boolean {
		const file = this.read();
		const record = file.custom.find((existing) => existing.def.id === id);
		if (!record) return false;
		delete record.removedAt;
		this.write(file);
		return true;
	},
	schedule(id: string, date: string): CustomMilestoneRecord | undefined {
		const file = this.read();
		const record = file.custom.find((existing) => existing.def.id === id && !existing.removedAt);
		if (!record) return undefined;
		if (record.date !== date) {
			record.date = date;
			delete record.outcome;
		}
		this.write(file);
		return record;
	},
	recordOutcome(id: string, outcome: DatedOutcome): CustomMilestoneRecord | undefined {
		const file = this.read();
		const record = file.custom.find((existing) => existing.def.id === id && !existing.removedAt);
		if (!record) return undefined;
		record.outcome = outcome;
		this.write(file);
		return record;
	},
};
