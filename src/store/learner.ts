import path from "node:path";
import { PATHS } from "../../config.ts";
import { LEARNER_FIELDS, type LearnerFields } from "../core/onboarding.ts";
import { readJsonCached, writeJsonAtomicCached } from "./file-cache.ts";

const FILE = () => path.join(PATHS.base, "learner.json");

function parseLearnerFields(raw: string): LearnerFields | null {
	const parsed: unknown = JSON.parse(raw);
	if (!parsed || typeof parsed !== "object") return null;
	const output: Record<string, unknown> = {};
	for (const key of LEARNER_FIELDS) {
		if ((parsed as Record<string, unknown>)[key] !== undefined) {
			output[key] = (parsed as Record<string, unknown>)[key];
		}
	}
	return output as LearnerFields;
}

export function readLearnerFieldsSnapshot(): { fields: Readonly<LearnerFields> | null; generation: number } {
	const result = readJsonCached<LearnerFields | null>(FILE(), parseLearnerFields, () => null);
	return { fields: result.value, generation: result.generation };
}

export function readLearnerFields(): LearnerFields | null {
	const cached = readLearnerFieldsSnapshot().fields;
	return cached ? structuredClone(cached) : null;
}

export function writeLearnerFields(fields: LearnerFields): void {
	const serialized = JSON.stringify(fields);
	const kept = readLearnerFieldsSnapshot().fields;
	if (kept && JSON.stringify(kept) === serialized) return;
	const copy = JSON.parse(serialized) as LearnerFields;
	writeJsonAtomicCached(FILE(), serialized, copy);
}
