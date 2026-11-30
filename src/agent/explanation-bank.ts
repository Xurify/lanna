import fs from "node:fs";
import path from "node:path";
import { PATHS } from "../../config.ts";
import { explanationNote, parseExplanationBank, type Explanation } from "../core/explanation-bank.ts";
import { isExplanationQuestion, isReferenceLookupTurn } from "../core/explain-question.ts";
import { referencePassagesIfFound } from "./tools/language.ts";

const banks = new Map<string, Explanation[]>();

export function explanationBank(profile: string): Explanation[] {
	let bank = banks.get(profile);
	if (!bank) {
		const file = path.join(PATHS.curriculum, profile, "explanations.md");
		bank = fs.existsSync(file) ? parseExplanationBank(fs.readFileSync(file, "utf-8")) : [];
		banks.set(profile, bank);
	}
	return bank;
}

export function checkedExplanationsFor(profile: string, text: string): string | null {
	if (!isExplanationQuestion(text)) return null;
	return explanationNote(explanationBank(profile), text);
}

export function referencePassagesFor(text: string): string | null {
	if (!isExplanationQuestion(text)) return null;
	const passages = referencePassagesIfFound(text);
	return passages ? `[Reference passages for this question]\n\n${passages}` : null;
}

export function referencePassagesForUsage(text: string): string | null {
	if (!isReferenceLookupTurn(text)) return null;
	const passages = referencePassagesIfFound(text);
	return passages ? `[Reference passages for this question]\n\n${passages}` : null;
}

export function explanationContextFor(text: string): string | null {
	return checkedExplanationsFor("slovak", text) ?? referencePassagesForUsage(text);
}
