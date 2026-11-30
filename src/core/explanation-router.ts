import { routerCatalog, type Explanation } from "./explanation-bank.ts";

export interface ExplanationRoute {
	entryId: string | null;
	exact: boolean;
}

export function routerSystemPrompt(bank: readonly Explanation[]): string {
	return `You route a Slovak learner's chat message to one checked grammar explanation entry, or null if none directly covers it.

Catalog:
${routerCatalog(bank)}

Return JSON only: {"id":"<entry-id>"|null,"exact":true|false}

Rules:
- Pick an entry id ONLY when that entry's core grammar rule directly explains the learner's question; if no catalog entry covers that specific grammatical distinction, ALWAYS output {"id":null,"exact":false} and never guess a loosely related entry.
- Never match on incidental shared words: questions about a specific verb's preposition or case frame, orthography or softness exceptions, contracted pronouns after prepositions, or formal vs. informal register distinctions do not belong to a general overview entry unless that entry explicitly explains that distinction.
- Set "exact": true when that single catalog entry directly and completely answers the learner's question on its own — including when the learner asks generally when to use a contrast the entry covers, asks about one main sub-rule that the entry directly states, or uses different everyday words illustrating the exact same rule.
- Set "exact": false when the entry only mentions the point in passing without explaining the learner's specific distinction or exception, when the question combines two distinct grammar rules requiring both, when it is a follow-up referring to an earlier chat message without naming a topic, or when the learner asks for translation, vocabulary meaning, or checking their own sentence rather than a grammar explanation.
- Return {"id":null,"exact":false} when no catalog entry covers the question's core topic.`;
}

export function parseRouterOutput(raw: string, validIds: ReadonlySet<string>): ExplanationRoute {
	const jsonText = /\{[\s\S]*\}/.exec(raw)?.[0];
	if (!jsonText) return { entryId: null, exact: false };
	try {
		const parsed = JSON.parse(jsonText) as { id?: unknown; exact?: unknown };
		const entryId = typeof parsed.id === "string" && validIds.has(parsed.id) ? parsed.id : null;
		const exact = entryId !== null && parsed.exact === true;
		return { entryId, exact };
	} catch {
		return { entryId: null, exact: false };
	}
}

const VERBATIM_PREFIX_CHARS = 80;

function normalizeWhitespace(text: string): string {
	return text.replace(/\s+/gu, " ").trim();
}

function alreadyShownVerbatim(priorAssistantTexts: readonly string[], body: string): boolean {
	const prefix = normalizeWhitespace(body).slice(0, VERBATIM_PREFIX_CHARS);
	if (!prefix) return false;
	return priorAssistantTexts.some((priorText) => {
		const normalizedPrior = normalizeWhitespace(priorText);
		return normalizedPrior.includes(prefix);
	});
}

export function canDeliverVerbatim(options: {
	route: ExplanationRoute;
	entry: Explanation | null;
	explanationLanguages: readonly string[];
	priorAssistantTexts: readonly string[];
	openQuestion: boolean;
	hasAttachment: boolean;
}): boolean {
	if (!options.route.exact || options.entry === null) return false;
	if (options.explanationLanguages[0] !== "en") return false;
	if (options.openQuestion || options.hasAttachment) return false;
	if (alreadyShownVerbatim(options.priorAssistantTexts, options.entry.body)) return false;
	return true;
}
