const ASKS_FOR_A_REASON =
	/\b(?:why|how come|differen\w*|instead of|explain\w*|rules?|prečo|rozdiel|vysvetli\w*|miks|vahe|seleta\w*|when (?:do|should|can|would|does|is|to)\b|what does .{1,60}\b(?:do|mean)\b|how (?:do|does|can|should|would) .{0,60}\b(?:work|make|form|build|conjugate|decline|use|say|write|change|tell)\b|conjugat\w*|declen\w*|declin\w*|(?:nominative|genitive|dative|accusative|locative|instrumental|vocative|prepositional|partitive|illative|inessive|elative|allative|adessive|ablative|translative|terminative|essive|abessive|comitative)\b|\bcases?\b|\bgender\b|plural|endings?|aspect|perfective|imperfective|tense|conditional|imperative|comparative|superlative|agree\w*)\b/iu;
const ASKS_FOR_A_REASON_IN_CYRILLIC = /почему|разниц|объясни|какой падеж/iu;
const CHOICE = /\sor\s+(?:\S+\s+){0,3}\S+\s*\?/iu;
const SPECIFIC_TOPIC =
	/[áäčďéíĺľňóôŕšťúýžõöü]|\p{Script=Cyrillic}|\b(?:why|prečo|rozdiel|instead of|nominative|genitive|dative|accusative|locative|instrumental|vocative|prepositional|partitive|illative|inessive|elative|allative|adessive|ablative|translative|terminative|essive|abessive|comitative|case|gender|plural|endings?|aspect|perfective|imperfective|tense|conditional|imperative|comparative|superlative|clitics?|prepositions?|conjugat\w*|declen\w*|declin\w*|demonstrativ\w*|possessiv\w*|reflexiv\w*)\b/iu;
const FOLLOW_UP_PHRASE =
	/^(?:(?:can|could|would) you )?(?:please )?(?:explain(?: (?:it|that|this))?(?: (?:again|another way|differently|simpler|more simply|once more|please))*|i don't (?:get|understand)(?: (?:it|that|this))?|simpler(?:,? please)?|(?:make|say|put) (?:it|that) (?:simpler|another way|differently)|what do you mean)[\s?.!]*$/iu;
const CHECK_OR_USAGE =
	/\b(?:check my sentence|is this (?:right|correct|slovak|russian|estonian)|correct (?:slovak|russian|estonian)|a typo|(?:can|could|should) i (?:(?:just|still|also|simply)\s+)?(?:say|write|use)|does .{1,40}\bmean\b|what time is|how do i (?:open|close|ask|address)|formal (?:email|letter)|czech|slang|\bty\b.{0,30}\bvy\b|\btykať\b|\bvykať\b|shouldn't it be|isn't that right|my textbook says|i'm sure .{1,40}\bmeans?\b|\bis it\b .{1,60}\?)\b/iu;

export function isFollowUpExplanationRequest(text: string): boolean {
	const trimmed = text.trim();
	if (!trimmed) return false;
	if (SPECIFIC_TOPIC.test(trimmed) || CHOICE.test(trimmed)) return false;
	return FOLLOW_UP_PHRASE.test(trimmed);
}

export function isExplanationQuestion(text: string): boolean {
	const trimmed = text.trim();
	if (trimmed.length < 6 || trimmed.startsWith("[")) return false;
	if (isFollowUpExplanationRequest(trimmed)) return false;
	return ASKS_FOR_A_REASON.test(trimmed) || ASKS_FOR_A_REASON_IN_CYRILLIC.test(trimmed) || CHOICE.test(trimmed);
}

export function isReferenceLookupTurn(text: string): boolean {
	const trimmed = text.trim();
	if (trimmed.length < 6 || trimmed.startsWith("[")) return false;
	if (isFollowUpExplanationRequest(trimmed)) return false;
	return isExplanationQuestion(trimmed) || CHECK_OR_USAGE.test(trimmed);
}
