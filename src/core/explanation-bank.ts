export interface Explanation {
	id: string;
	topic: string;
	asked: string[];
	checked: string;
	body: string;
}

const fold = (text: string) => text.normalize("NFC").toLowerCase();

export function parseExplanationBank(markdown: string): Explanation[] {
	const entries: Explanation[] = [];
	for (const section of markdown.split(/^## /mu).slice(1)) {
		const [heading = "", ...lines] = section.split(/\r?\n/u);
		const topic = lines.find((line) => line.startsWith("Topic:"));
		const asked = lines.find((line) => line.startsWith("Asked:"));
		const checked = lines.find((line) => line.startsWith("Checked:"));
		if (!topic || !asked || !checked) {
			throw new Error(`explanation ${heading.trim()} needs a Topic:, Asked: and Checked: line`);
		}
		const body = lines
			.filter((line) => line !== topic && line !== asked && line !== checked)
			.join("\n")
			.trim();
		entries.push({
			id: heading.trim(),
			topic: topic.slice("Topic:".length).trim(),
			asked: asked
				.slice("Asked:".length)
				.split(",")
				.map((word) => fold(word.trim()))
				.filter(Boolean),
			checked: checked.slice("Checked:".length).trim(),
			body,
		});
	}
	return entries;
}

function mentions(text: string, phrase: string): boolean {
	let from = 0;
	for (;;) {
		const index = text.indexOf(phrase, from);
		if (index < 0) return false;
		const before = text[index - 1];
		const after = text[index + phrase.length];
		const atWordEdge = (neighbor: string | undefined, edgeChar: string | undefined) =>
			neighbor === undefined || !/[\p{L}\p{N}]/u.test(neighbor) || !/[\p{L}\p{N}]/u.test(edgeChar ?? "");
		if (atWordEdge(before, phrase[0]) && atWordEdge(after, phrase.at(-1))) return true;
		from = index + 1;
	}
}

export function matchExplanations(bank: Explanation[], question: string, limit = 2): Explanation[] {
	const text = fold(question);
	return bank
		.map((entry, order) => ({
			entry,
			order,
			score: entry.asked.reduce(
				(total, phrase) => total + (mentions(text, phrase) ? phrase.split(/\s+/u).length : 0),
				0,
			),
		}))
		.filter((match) => match.score > 0)
		.sort((left, right) => right.score - left.score || left.order - right.order)
		.slice(0, limit)
		.map((match) => match.entry);
}

export function findExplanationById(bank: readonly Explanation[], entryId: string): Explanation | undefined {
	return bank.find((entry) => entry.id === entryId);
}

export function routerCatalog(bank: readonly Explanation[]): string {
	return bank.map((entry) => `- ${entry.id}: ${entry.topic}`).join("\n");
}

const LANGUAGE_NAMES: Record<string, string> = { slovak: "Slovak", russian: "Russian", estonian: "Estonian" };

export function bankLanguageName(profile: string): string {
	return LANGUAGE_NAMES[profile] ?? profile.charAt(0).toUpperCase() + profile.slice(1);
}

function referenceToolsFor(profile: string): string {
	return profile === "slovak" ? "`slovak_reference`" : "`lookup_word` or `research`";
}

export function bankIntro(profile: string): string {
	return `[Checked explanations for this question] These were checked claim by claim against the ${bankLanguageName(profile)} reference. Build your answer on them: keep their exact conditions, exceptions, and examples. Never shorten a condition into a broader claim (never drop gender, animacy, case, or fixed exceptions to save words), and never invent a rule, reason, or comparison that is not stated here or in the reference. If a checked entry here is on a different topic than the learner's question, ignore it and search with ${referenceToolsFor(profile)} instead.`;
}

export function partialBankIntro(profile: string): string {
	const passages =
		profile === "slovak"
			? "the reference passages below (or call `slovak_reference` / `lookup_word`)"
			: `${referenceToolsFor(profile)}`;
	return `[Related checked entry (partial match only)] This entry only partially relates to the learner's message and does NOT answer their exact question on its own. Answer the learner's specific question from ${passages}, and ignore any rule or example here that does not directly apply.`;
}

export const BANK_INTRO = bankIntro("slovak");

export const PARTIAL_BANK_INTRO = partialBankIntro("slovak");

export function explanationNoteForEntries(
	entries: readonly Explanation[],
	options?: { partial?: boolean; profile?: string },
): string | null {
	if (entries.length === 0) return null;
	const profile = options?.profile ?? "slovak";
	const intro = options?.partial ? partialBankIntro(profile) : bankIntro(profile);
	return [intro, ...entries.map((entry) => `### ${entry.id}\n\n${entry.body}`)].join("\n\n");
}

export function explanationNote(bank: Explanation[], question: string, profile = "slovak"): string | null {
	return explanationNoteForEntries(matchExplanations(bank, question), { profile });
}
