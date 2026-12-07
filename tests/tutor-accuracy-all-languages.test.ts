import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { createFauxCore, fauxAssistantMessage, fauxText } from "@earendil-works/pi-ai";
import { withProfile } from "../config.ts";
import { resolveExplainTurn } from "../src/agent/explain-turn.ts";
import { explanationContextFor, partialBankNoteForUsage } from "../src/agent/explanation-bank.ts";
import { composeInstructions } from "../src/agent/teacher-agent.ts";
import { isExplanationQuestion } from "../src/core/explain-question.ts";
import {
	bankIntro,
	matchExplanations,
	partialBankIntro,
	parseExplanationBank,
	type Explanation,
} from "../src/core/explanation-bank.ts";
import { routerSystemPrompt } from "../src/core/explanation-router.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PROFILES = ["slovak", "russian", "estonian"] as const;
const bankOf = (profile: string): Explanation[] =>
	parseExplanationBank(fs.readFileSync(path.join(ROOT, "curriculum", profile, "explanations.md"), "utf8"));

// Composed chat prompt bytes on main before this change; every profile must stay at least 25% below.
const PROMPT_BASELINE_BYTES = { slovak: 36_328, russian: 30_341, estonian: 29_749 } as const;

describe("the base chat prompt per language", () => {
	for (const profile of PROFILES) {
		it(`${profile} stays at least 25% below its baseline`, () => {
			const bytes = withProfile(profile, () => Buffer.byteLength(composeInstructions("chat"), "utf8"));
			const budget = Math.floor(PROMPT_BASELINE_BYTES[profile] * 0.75);
			assert.ok(bytes <= budget, `${profile} prompt is ${bytes} bytes, over its ${budget}-byte budget`);
		});
	}

	it("keeps the Slovak-only tools out of the Russian and Estonian prompts' own doctrine", () => {
		for (const profile of ["russian", "estonian"] as const) {
			const language = fs.readFileSync(path.join(ROOT, `src/agent/prompts/language/10-${profile}.md`), "utf8");
			assert.ok(!language.includes("check_slovak"), profile);
			assert.ok(!language.includes("slovak_reference"), profile);
		}
	});
});

describe("the checked explanation banks", () => {
	for (const profile of PROFILES) {
		it(`${profile} parses into entries with an id, topic, triggers, source and body`, () => {
			const bank = bankOf(profile);
			assert.ok(bank.length >= 18, `${profile} has only ${bank.length} entries`);
			const ids = new Set<string>();
			for (const entry of bank) {
				assert.match(entry.id, /^[a-z0-9]+(?:-[a-z0-9]+)*$/u, `${profile}: bad id ${entry.id}`);
				assert.ok(!ids.has(entry.id), `${profile}: duplicate id ${entry.id}`);
				ids.add(entry.id);
				assert.ok(entry.topic.trim(), `${profile}/${entry.id}: no topic`);
				assert.ok(entry.asked.length > 0, `${profile}/${entry.id}: no Asked triggers`);
				assert.ok(entry.checked.trim(), `${profile}/${entry.id}: no Checked source`);
				assert.ok(entry.body.trim().length > 80, `${profile}/${entry.id}: body too short`);
				assert.ok(
					!/\b(?:acc|gen|dat|loc|ins|nom|sg|pl|fem|masc|neut)\.\s/iu.test(entry.body),
					`${profile}/${entry.id}: abbreviated grammar word`,
				);
			}
		});
	}

	it("introduces each bank in its own language and points away from Slovak tools elsewhere", () => {
		assert.match(bankIntro("slovak"), /Slovak reference[\s\S]*`slovak_reference`/u);
		for (const [profile, name] of [
			["russian", "Russian"],
			["estonian", "Estonian"],
		] as const) {
			for (const intro of [bankIntro(profile), partialBankIntro(profile)]) {
				assert.ok(!intro.includes("slovak_reference"), `${profile} intro names a Slovak tool`);
				assert.match(intro, /`lookup_word` or `research`/u);
			}
			assert.ok(bankIntro(profile).includes(`${name} reference`));
		}
	});

	it("routes with a catalog of the profile's own entries", () => {
		for (const [profile, name] of [
			["russian", "Russian"],
			["estonian", "Estonian"],
		] as const) {
			const bank = bankOf(profile);
			const prompt = routerSystemPrompt(bank, profile);
			assert.ok(prompt.startsWith(`You route a ${name} learner's chat message`));
			for (const entry of bank) assert.ok(prompt.includes(`- ${entry.id}: `), `${profile}: ${entry.id} missing`);
		}
	});
});

describe("explanation questions beyond Slovak", () => {
	it("catches Russian questions in English and in Cyrillic", () => {
		for (const question of [
			"Почему говорят два стола, а не два столы?",
			"Какой падеж после без?",
			"Why is it в школе but в школу?",
			"When do I use the prepositional case?",
		]) {
			assert.ok(isExplanationQuestion(question), question);
		}
	});

	it("catches Estonian questions with case names and the Estonian question word", () => {
		for (const question of [
			"Miks on kaks autot, mitte kaks autod?",
			"When do I use the partitive?",
			"Is it majja or majasse?",
			"What is the difference between the illative and the allative?",
		]) {
			assert.ok(isExplanationQuestion(question), question);
		}
	});

	it("attaches the Russian and Estonian checked notes with their own intro", () => {
		for (const [profile, question] of [
			["russian", "Why is it два стола but пять столов?"],
			["estonian", "Why is the object in the partitive in ma ei ostnud leiba?"],
		] as const) {
			const note = explanationContextFor(question, profile);
			assert.ok(note, `${profile}: no note for ${question}`);
			assert.ok(note.startsWith(bankIntro(profile)), profile);
			assert.ok(!note.includes("[Reference passages"), `${profile}: Slovak passages leaked`);
		}
	});

	it("gives Russian and Estonian sentence checks a partial note, since they have no reference passages", () => {
		for (const [profile, question] of [
			["russian", "Is 'Я иду в банке' right?"],
			["estonian", "Where does the verb go when the sentence starts with an adverb?"],
		] as const) {
			assert.ok(!isExplanationQuestion(question), question);
			const note = explanationContextFor(question, profile);
			assert.ok(note?.startsWith(partialBankIntro(profile)), `${profile}: no partial note for ${question}`);
		}
		assert.equal(partialBankNoteForUsage("Is 'Idem do banky' right?", "slovak"), null);
		assert.equal(partialBankNoteForUsage("Let's practise ordering coffee.", "russian"), null);
	});

	it("resolves Russian and Estonian explanation turns through the router", async () => {
		for (const profile of ["russian", "estonian"] as const) {
			const entry = bankOf(profile)[0]!;
			const faux = createFauxCore({});
			faux.setResponses([
				() => fauxAssistantMessage([fauxText(`{"id":"${entry.id}","exact":true}`)]),
				() => fauxAssistantMessage([fauxText(`{"id":"${entry.id}","exact":false}`)]),
			]);
			const routerEngine = { model: faux.getModel(), streamFn: faux.streamSimple };
			const question = "Why is the ending different here?";
			const verbatim = await resolveExplainTurn({ profile, question, routerEngine });
			assert.equal(verbatim.kind, "verbatim", profile);
			assert.equal(verbatim.kind === "verbatim" && verbatim.entry.id, entry.id);
			const guided = await resolveExplainTurn({ profile, question, routerEngine });
			assert.equal(guided.kind, "guided", profile);
			if (guided.kind !== "guided") continue;
			assert.equal(guided.referencePassages, null, `${profile}: Slovak passages leaked`);
			assert.ok(guided.note?.startsWith(partialBankIntro(profile)), profile);
		}
	});
});

interface LabeledItem {
	id: string;
	question?: string;
	turns?: string[];
	bank?: string | null;
}

describe("keyword routing on the labeled eval sets", () => {
	const evalDir = path.join(ROOT, "scripts", "eval");
	const sets = fs.readdirSync(evalDir).filter((file) => /^chat-explain(?:-[\w-]+)?\.json$/u.test(file));

	it("covers all three languages", () => {
		const profiles = new Set(
			sets.map(
				(file) =>
					(JSON.parse(fs.readFileSync(path.join(evalDir, file), "utf8")) as { profile?: string }).profile ?? "slovak",
			),
		);
		for (const profile of PROFILES) assert.ok(profiles.has(profile), `no eval set for ${profile}`);
	});

	for (const file of sets) {
		it(`${file}: at least 98% right top match and no wrong note`, () => {
			const set = JSON.parse(fs.readFileSync(path.join(evalDir, file), "utf8")) as {
				profile?: string;
				items: LabeledItem[];
			};
			const profile = set.profile ?? "slovak";
			const bank = bankOf(profile);
			let labeled = 0;
			let right = 0;
			const wrong: string[] = [];
			for (const item of set.items) {
				const question = item.question ?? item.turns?.[0] ?? "";
				if (item.bank === undefined) continue;
				const reachesTheBank =
					isExplanationQuestion(question) ||
					(profile !== "slovak" && partialBankNoteForUsage(question, profile) !== null);
				if (!reachesTheBank && (profile === "slovak" || item.bank === null)) continue;
				labeled += 1;
				const top = matchExplanations(bank, question, 1)[0]?.id ?? null;
				if (top === item.bank) right += 1;
				else if (top !== null) wrong.push(`${item.id}: ${top} (expected ${item.bank})`);
			}
			assert.ok(labeled > 0, `${file} has no labeled explanation questions`);
			assert.deepEqual(wrong, [], `${file}: a wrong entry would be attached`);
			assert.ok(right / labeled >= 0.98, `${file}: ${right} of ${labeled} right`);
		});
	}
});
