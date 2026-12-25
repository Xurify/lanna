import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";

const data = fs.mkdtempSync(path.join(os.tmpdir(), "lanna-write-check-"));
process.env.LANNA_DATA_DIR = data;
process.env.LANNA_PROFILE = "slovak";

const { checkCases } = await import("../src/core/case-check.ts");
const { applyFixes, HELP_COST, isCertain, SLIP_XP, slipXp, textXp } = await import("../src/core/writing-check.ts");
const { checkWritten, tryWrittenFix } = await import("../src/server/written-text.ts");
const { loadLexicon } = await import("../src/agent/lexicon.ts");
const { exampleText } = await import("../src/core/review.ts");

let lexicon: NonNullable<ReturnType<typeof loadLexicon>>;
before(() => {
	lexicon = loadLexicon()!;
});
after(() => fs.rmSync(data, { recursive: true, force: true }));

const only = (text: string) => {
	const { slips } = checkWritten(text);
	assert.equal(slips.length, 1, `${text}: ${JSON.stringify(slips.map((s) => [s.rule, s.found]))}`);
	return slips[0]!;
};

test("a correct text has no slips", () => {
	const text =
		"Ahoj, volám sa Peter. Bývam v Bratislave a pracujem v škole. Ráno pijem kávu s mliekom. V sobotu idem do mesta a kúpim si knihu.";
	assert.deepEqual(checkWritten(text).slips, []);
});

test("a dictionary form after a preposition is pointed at, and the ladder names the case before it shows the form", () => {
	const slip = only("Každý deň idem do škola.");
	assert.equal(slip.found, "do škola");
	assert.equal(slip.unit, "gen");
	assert.deepEqual(
		slip.help.map((step) => step.id),
		["question", "rule", "form"],
	);
	const [question, rule, form] = slip.help.map((step) => step.text);
	assert.equal(question, "Which case does “do” take here?");
	assert.match(rule!, /takes the genitive/);
	assert.ok(!question!.includes("školy") && !rule!.includes("školy"), "the form stays hidden until the last step");
	assert.match(form!, /školy \(genitive singular\)/);
});

test("a preposition with two cases names both and offers both forms", () => {
	const slip = only("Kniha je na škola.");
	assert.match(slip.help[1]!.text, /locative for where something is, and the accusative for movement/);
	assert.match(slip.help[2]!.text, /škole \(locative singular\) or školu \(accusative singular\)/);
	assert.equal(slip.expected, undefined);
});

test("the object, the person ending, a rule and a missing mark are each found at their own spot", () => {
	const text = "Mám kniha. Ja ideš domov. To nieje dobre. Dakujem pekne.";
	const slips = checkWritten(text).slips;
	assert.deepEqual(
		slips.map((slip) => [slip.rule, text.slice(slip.start, slip.end), slip.expected]),
		[
			["object-case", "Mám kniha", "Mám knihu"],
			["verb-person", "Ja ideš", "Ja idem"],
			["nie-je", "nieje", "nie je"],
			["accent", "Dakujem", "Ďakujem"],
		],
	);
	assert.ok(slips.every(isCertain));
});

test("a close miss is a question, not a slip, and a name or an unknown word is left alone", () => {
	const slip = only("Objednal som si kávu so zeleninom.");
	assert.equal(slip.kind, "unsure");
	assert.equal(isCertain(slip), false);
	assert.match(slip.help[0]!.text, /does not know this word/);
	assert.match(slip.help[1]!.text, /zeleninou/);
	assert.deepEqual(checkWritten("Volám sa Xurify a bývam v Brne.").slips, []);
});

test("a decomposed accent from a phone keyboard reads the same as a composed one", () => {
	assert.deepEqual(checkWritten("Ráno pijem kávu.".normalize("NFD")).slips, []);
});

test("a fix passes only when the spot is right", () => {
	const text = "Každý deň idem do škola.";
	const { id } = only(text);
	assert.deepEqual(tryWrittenFix(text, id, "do školy"), { fixed: true });
	assert.deepEqual(tryWrittenFix(text, id, "do práce"), { fixed: true });
	assert.deepEqual(tryWrittenFix(text, id, " do   školy "), { fixed: true });
	assert.deepEqual(tryWrittenFix(text, id, "do škola"), { fixed: false, reason: "same" });
	assert.deepEqual(tryWrittenFix(text, id, "  "), { fixed: false, reason: "empty" });
	assert.deepEqual(tryWrittenFix(text, id, "do xqzkoly"), { fixed: false, reason: "unknown-word" });
	const wrongCase = tryWrittenFix(text, id, "do škole");
	assert.ok(!wrongCase.fixed && wrongCase.reason === "slip" && wrongCase.slip.found === "do škole");
	assert.throws(() => tryWrittenFix("Celkom iný text.", id, "do školy"), /changed since it was checked/);
});

test("help is priced step by step, a fix always earns something, and an unfixed or unsure spot earns nothing", () => {
	const slip = only("Každý deň idem do škola.");
	assert.deepEqual(
		[0, 1, 2, 3].map((used) => slipXp(slip, used, true)),
		[
			SLIP_XP,
			SLIP_XP - HELP_COST.question,
			SLIP_XP - HELP_COST.question - HELP_COST.rule,
			SLIP_XP - HELP_COST.question - HELP_COST.rule - HELP_COST.form,
		],
	);
	assert.equal(slipXp(slip, 3, true) > 0, true);
	assert.equal(slipXp(slip, 0, false), 0);
	assert.equal(slipXp({ ...slip, kind: "unsure" }, 0, true), 0);
	assert.equal(textXp("jeden dva tri štyri"), 2);
	assert.equal(textXp("slovo ".repeat(500)), 30);
});

test("several fixes land at their own places whatever their length", () => {
	const text = "Mám kniha a idem do škola.";
	const [first, second] = checkWritten(text).slips;
	assert.equal(
		applyFixes(text, [
			{ start: first!.start, end: first!.end, fix: "Mám veľkú knihu" },
			{ start: second!.start, end: second!.end, fix: "do školy" },
		]),
		"Mám veľkú knihu a idem do školy.",
	);
});

test("the case check raises no alarm on any verified Slovak sentence in the dictionary", () => {
	const sentences = new Set(
		lexicon.entries.flatMap((entry) => entry.examples.filter((x) => !x.rejected).map((x) => exampleText(x))),
	);
	assert.ok(sentences.size > 30_000);
	const lookup = { entriesOf: (form: string) => lexicon.byForm.get(form) ?? [] };
	const alarms = [...sentences].filter((text) => checkCases(text.normalize("NFC"), "slovak", lookup).length > 0);
	assert.deepEqual(alarms, []);
});

test("shipped stories, which the check never saw, raise no certain slip", () => {
	const dir = "curriculum/slovak/stories";
	const lines = fs
		.readdirSync(dir)
		.flatMap(
			(file) =>
				(JSON.parse(fs.readFileSync(path.join(dir, file), "utf8")) as { sentences: Array<{ sk: string }> }).sentences,
		)
		.map((sentence) => sentence.sk);
	assert.ok(lines.length > 100);
	const flagged = lines.flatMap((line) =>
		checkWritten(line)
			.slips.filter(isCertain)
			.map((slip) => slip.found),
	);
	assert.deepEqual([...new Set(flagged)], []);
});
