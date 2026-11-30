const ASKS_FOR_A_REASON =
	/\b(?:why|how come|differen\w*|instead of|explain\w*|rules?|prečo|rozdiel|vysvetli\w*|when (?:do|should|can|would|does|is|to)\b|what does .{1,60}\b(?:do|mean)\b|how (?:do|does|can|should|would) .{0,60}\b(?:work|make|form|build|conjugate|decline|use|say|write|change)\b|conjugat\w*|declen\w*|declin\w*|(?:nominative|genitive|dative|accusative|locative|instrumental|vocative)\b|\bcase\b|plural|endings?|aspect|perfective|imperfective|tense|conditional|imperative|comparative|superlative|agree\w*)\b/iu;
const CHOICE = /\sor\s+(?:\S+\s+){0,3}\S+\s*\?/iu;

export function isExplanationQuestion(text: string): boolean {
	const trimmed = text.trim();
	if (trimmed.length < 6 || trimmed.startsWith("[")) return false;
	return ASKS_FOR_A_REASON.test(trimmed) || CHOICE.test(trimmed);
}
