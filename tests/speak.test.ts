import assert from "node:assert/strict";
import { test } from "node:test";
import { loadLexicon } from "../src/agent/lexicon.ts";
import { purposeScenes, PURPOSES } from "../src/core/onboarding.ts";
import {
	briefParts,
	foldedWords,
	parseSummary,
	parseTutorReply,
	sceneCounterpart,
	SPEAK_SCENES,
	speakCounts,
	speakXp,
	wordMatch,
} from "../src/core/speak.ts";
import { STRAND_MINUTES, strandBalance } from "../src/core/strands.ts";
import { correctionSlip } from "../src/server/speak.ts";

test("every scene the purposes point at exists", () => {
	for (const p of PURPOSES)
		for (const id of purposeScenes([p.id]))
			assert.ok(
				SPEAK_SCENES.some((s) => s.id === id),
				`${p.id} → ${id}`,
			);
	for (const s of SPEAK_SCENES) assert.ok(s.task.length > 10 && s.brief.length > 10);
});

test("parseTutorReply: JSON in, a turn out; a prompt needs both the slip and the hint; prose is taken as the line", () => {
	const r = parseTutorReply(
		'```json\n{"sk":"Dobrý deň! Čo si dáte?","en":"Hello! What will you have?","prompt":null,"repaired":false,"end":false}\n```',
	);
	assert.equal(r.sk, "Dobrý deň! Čo si dáte?");
	assert.equal(r.en, "Hello! What will you have?");
	assert.equal(r.prompt, undefined);
	const p = parseTutorReply(
		'{"sk":"(do škol…? skús ešte raz) Áno?","en":"...","prompt":{"yours":"idem do škola","hint":"(do škol…? skús ešte raz)","kind":"case"},"end":false}',
	);
	assert.deepEqual(p.prompt, { yours: "idem do škola", hint: "(do škol…? skús ešte raz)", kind: "case" });
	const half = parseTutorReply('{"sk":"Áno.","en":"Yes.","prompt":{"yours":"","hint":"(skús)","kind":"verb"}}');
	assert.equal(half.prompt, undefined, "a prompt without the learner's words is dropped");
	const odd = parseTutorReply(
		'{"sk":"Áno.","en":"Yes.","prompt":{"yours":"x","hint":"y","kind":"nonsense"},"repaired":true,"end":true}',
	);
	assert.equal(odd.prompt?.kind, "other");
	assert.equal(odd.repaired, true);
	assert.equal(odd.end, true);
	const prose = parseTutorReply("Dobrý deň, nech sa páči.");
	assert.equal(prose.sk, "Dobrý deň, nech sa páči.");
	assert.equal(prose.en, "");
	const wrapped = parseTutorReply('Here you go: {"sk":"Ahoj!","en":"Hi!"} hope that helps');
	assert.equal(wrapped.sk, "Ahoj!");
});

test("parseSummary: at most three corrections with both sides, two phrases, a note; garbage gives an empty summary", () => {
	const s = parseSummary(
		JSON.stringify({
			corrections: [
				{ yours: "idem do škola", right: "idem do školy", rule: "do takes the genitive", kind: "case", lemma: "škola" },
				{ yours: "ja chcem kávu", right: "chcem kávu", rule: "drop the pronoun", kind: "order" },
				{ yours: "", right: "x" },
				{ yours: "a", right: "b", kind: "verb" },
				{ yours: "c", right: "d", kind: "verb" },
			],
			keep: ["Nech sa páči.", "Ďakujem pekne.", "extra"],
			note: "Clear and polite.",
		}),
	);
	assert.equal(s.corrections.length, 3);
	assert.equal(s.corrections[0]!.lemma, "škola");
	assert.equal(s.corrections[1]!.lemma, undefined);
	assert.deepEqual(s.keep, ["Nech sa páči.", "Ďakujem pekne.", "extra"]);
	assert.equal(s.note, "Clear and polite.");
	assert.deepEqual(parseSummary("not json at all"), { corrections: [], keep: [], unreadable: true });
});

test("speakXp and speakCounts: lines, prompts and repairs", () => {
	assert.equal(speakXp(0, 0), 0);
	assert.equal(speakXp(5, 2), 5 * 3 + 2 * 5 + 10);
	assert.equal(speakXp(14, 0), 10 * 3 + 10, "lines beyond the cap earn nothing more");
	const c = speakCounts([
		{ role: "tutor", text: "a", at: "" },
		{ role: "learner", text: "b", at: "" },
		{ role: "tutor", text: "c", at: "", prompt: { yours: "b", hint: "h", kind: "case" } },
		{ role: "learner", text: "d", at: "" },
		{ role: "tutor", text: "e", at: "", repaired: true },
	]);
	assert.deepEqual(c, { learner: 2, prompts: 1, repaired: 1, spoken: 0, clear: 0 });
});

test("wordMatch: diacritics and punctuation fold, order does not matter, missing and extra words are named", () => {
	assert.deepEqual(foldedWords("Dobrý deň, prosím kávu."), ["dobry", "den", "prosim", "kavu"]);
	const m = wordMatch("Prosím si jednu kávu.", "prosim si kavu jednu");
	assert.equal(m.score, 1);
	const partial = wordMatch("Prosím si jednu kávu.", "Prosím kávu a čaj");
	assert.equal(partial.score, 0.5);
	assert.deepEqual(partial.missing, ["si", "jednu"]);
	assert.deepEqual(partial.extra, ["a", "caj"]);
	assert.equal(wordMatch("", "čokoľvek").score, 1);
});

test("the strand balance counts a spoken scene as output and the speed rounds as fluency", () => {
	const b = strandBalance([{ speaks: 1, fasts: 1, rereads: 1, blitz: 0 }]);
	assert.equal(b.minutes.output, STRAND_MINUTES.speak);
	assert.equal(b.minutes.fluency, STRAND_MINUTES.fast + STRAND_MINUTES.reread);
});

test("correctionSlip: a case-form slip finds its drill and atlas cell; anything else is nothing", async () => {
	const lexicon = loadLexicon();
	const hit = correctionSlip(
		{
			yours: "Ako ďaleko je to od stanica?",
			right: "Ako ďaleko je to od stanice?",
			rule: "od takes the genitive",
			kind: "case",
			slug: "stanica",
		},
		lexicon,
	);
	assert.deepEqual(hit, { drill: "gen", slip: "base", cell: { row: "G", col: "fem" }, gender: "feminine" });
	assert.equal(
		correctionSlip(
			{ yours: "Ja robit doma.", right: "Ja robím doma.", rule: "the present ending", kind: "verb", slug: "robit" },
			lexicon,
		),
		null,
		"a verb form is not a case slip",
	);
	assert.equal(
		correctionSlip({ yours: "x", right: "y", rule: "r", kind: "other" }, lexicon),
		null,
		"no slug, no lookup",
	);
	assert.equal(
		correctionSlip(
			{
				yours: "Ako ďaleko je to od stanice?",
				right: "Ako ďaleko je to od stanice?",
				rule: "r",
				kind: "case",
				slug: "stanica",
			},
			lexicon,
		),
		null,
		"said right: no slip",
	);
});

test("a scene's brief gives who you meet, without the tutor's \"you are\"", async () => {
	assert.equal(
		sceneCounterpart("a waiter in a small café in Bratislava's old town; I want to order coffee"),
		"A waiter in a small café in Bratislava's old town",
	);
	assert.equal(
		sceneCounterpart("my new colleague at the office; we meet at the coffee machine"),
		"Your new colleague at the office",
	);
	// A generated story bible wrote the brief as an instruction to the tutor.
	const kadri =
		"You are Kadri, the friendly owner of a small café on Raekoja plats in Tartu. It is morning and the learner comes to the counter.";
	assert.equal(sceneCounterpart(kadri), "Kadri, the friendly owner of a small café on Raekoja plats in Tartu");
	assert.deepEqual(briefParts(kadri), {
		role: "Kadri, the friendly owner of a small café on Raekoja plats in Tartu",
		situation: "It is morning and the learner comes to the counter",
	});
	for (const s of SPEAK_SCENES) assert.ok(!/^you are/i.test(sceneCounterpart(s.brief)), s.id);
});
