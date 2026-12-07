import fs from "node:fs";
import path from "node:path";
import { activeProfile, PATHS } from "../../config.ts";
import {
	explanationNote,
	explanationNoteForEntries,
	matchExplanations,
	parseExplanationBank,
	type Explanation,
} from "../core/explanation-bank.ts";
import {
	isExplanationQuestion,
	isFollowUpExplanationRequest,
	isReferenceLookupTurn,
} from "../core/explain-question.ts";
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
	return explanationNote(explanationBank(profile), text, profile);
}

export function referencePassagesFor(text: string, profile = "slovak"): string | null {
	if (profile !== "slovak" || !isExplanationQuestion(text)) return null;
	const passages = referencePassagesIfFound(text);
	return passages ? `[Reference passages for this question]\n\n${passages}` : null;
}

export function referencePassagesForUsage(text: string, profile = "slovak"): string | null {
	if (profile !== "slovak" || !isReferenceLookupTurn(text)) return null;
	const passages = referencePassagesIfFound(text);
	return passages ? `[Reference passages for this question]\n\n${passages}` : null;
}

const ASKS_ABOUT_A_FORM = /\?|\b(?:error|mistake|wrong|correct)\b/iu;

export function partialBankNoteForUsage(text: string, profile: string): string | null {
	const trimmed = text.trim();
	if (profile === "slovak" || trimmed.startsWith("[") || isFollowUpExplanationRequest(trimmed)) return null;
	if (!ASKS_ABOUT_A_FORM.test(trimmed)) return null;
	return explanationNoteForEntries(matchExplanations(explanationBank(profile), trimmed), { partial: true, profile });
}

export function explanationContextFor(text: string, profile: string = activeProfile()): string | null {
	return (
		checkedExplanationsFor(profile, text) ??
		referencePassagesForUsage(text, profile) ??
		partialBankNoteForUsage(text, profile)
	);
}
