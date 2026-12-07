/**
 * The Slovak checker (src/core/slovak-check.ts): rules a program checks for
 * certain, and never a false alarm on the correct sentences the accuracy
 * eval saw models reject (docs/research/slovak-accuracy-eval.md).
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { checkerNote, checkSlovak, ownReplyNote, type SlovakLookup } from "../src/core/slovak-check.ts";

const GENDERS: Record<string, string[]> = {
	ženy: ["feminine"],
	sestry: ["feminine"],
	okná: ["neuter"],
	deti: ["neuter"],
	stoly: ["masculine-inanimate"],
	psy: ["masculine-animate"],
	bratia: ["masculine-animate"],
	hodiny: ["feminine", "plural-only"],
};
const lookup: SlovakLookup = {
	genders: (form) => GENDERS[form] ?? [],
	isVerifiedExample: (text) => text === "Nevlastní auto, jazdí len na bicykli.",
};
const rules = (text: string) => checkSlovak(text, lookup).issues.map((i) => i.rule);

describe("the Slovak checker", () => {
	it("asks for so/zo/ku/vo before the sounds that need them, keeping the capital", () => {
		assert.deepEqual(checkSlovak("Išiel som s sestrou do mesta.").issues[0]?.fix, "so sestrou");
		assert.deepEqual(checkSlovak("Z školy idem domov.").issues[0]?.fix, "Zo školy");
		assert.deepEqual(checkSlovak("Idem k kamarátovi.").issues[0]?.fix, "ku kamarátovi");
		assert.deepEqual(checkSlovak("Bývam v Viedni.").issues[0]?.fix, "vo Viedni");
	});

	it("is silent on the forms that are right", () => {
		for (const ok of [
			"Stretli sme sa so susedmi.",
			"Idem zo školy.",
			"Som v škole.",
			"Idem s mamou.",
			"Idem k lekárovi.",
			"Bojím sa psov.",
			"Páči sa mi to.",
		]) {
			assert.deepEqual(rules(ok), [], ok);
		}
	});

	it("puts sa/si before a short dative and the auxiliary second after a pronoun", () => {
		assert.deepEqual(
			checkSlovak("Mi sa páči ten film.").issues[0]?.fix,
			"Páči sa mi",
			"never opens the clause with a clitic",
		);
		assert.deepEqual(checkSlovak("Mi sa to páči.").issues[0]?.fix, "Páči sa mi to");
		assert.deepEqual(checkSlovak("Áno, mi sa páči.").issues[0]?.fix, "páči sa mi");
		assert.deepEqual(checkSlovak("Ten film mi sa páči.").issues[0]?.fix, "sa mi");
		assert.deepEqual(checkSlovak("Páči mi sa to.").issues[0]?.fix, "sa mi");
		assert.deepEqual(checkSlovak("Kúpil mu si auto?").issues[0]?.fix, "si mu");
		assert.deepEqual(checkSlovak("Ja čítal som knihu.").issues[0]?.fix, "Ja som čítal");
		assert.deepEqual(checkSlovak("My boli sme doma.").issues[0]?.fix, "My sme boli");
		for (const ok of [
			"Nám sa to páči.",
			"Jej sa to nepáči.",
			"Im sa páčilo v Bratislave.",
			"Zdá sa mi, že prší.",
			"Daj mi, prosím, vodu.",
			"Ja som čítal knihu.",
			"Čítal som knihu.",
			"My sme boli doma.",
			"Ty si môj brat.",
		]) {
			assert.deepEqual(rules(ok), [], ok);
		}
	});

	it("knows nie je is two words and Slovak has no ř, ě, ů", () => {
		assert.deepEqual(checkSlovak("Môj brat nieje doma.").issues[0]?.fix, "nie je");
		assert.deepEqual(rules("To je řeka."), ["czech-letter"]);
		assert.deepEqual(rules("Počúvam Dvořáka."), [], "a Czech name is not a Czech word");
	});

	it("flags budem with a perfective infinitive or ísť, also after a clitic, but not a modal in between", () => {
		assert.deepEqual(rules("Zajtra budem napísať list."), ["budem-perfective"]);
		assert.deepEqual(rules("Budem to urobiť zajtra."), ["budem-perfective"]);
		assert.deepEqual(rules("Budem ísť do Bratislavy."), ["budem-ist"]);
		assert.equal(checkSlovak("Budem ísť do Bratislavy.").issues[0]?.fix, "Pôjdem");
		assert.deepEqual(rules("Budem musieť urobiť úlohu."), []);
		assert.deepEqual(rules("Zajtra budem písať list."), []);
		assert.deepEqual(rules("Zajtra pôjdem do Bratislavy."), []);
	});

	it("flags Czech jedná sa o while leaving standard jednať alone", () => {
		assert.deepEqual(rules("Jedná sa o problém."), ["bohemism"]);
		assert.equal(checkSlovak("Jedná sa o problém.").issues[0]?.fix, "Ide o");
		assert.equal(checkSlovak("Včera jednalo sa o čas.").issues[0]?.fix, "išlo o");
		assert.deepEqual(rules("Jednali sme o cene."), []);
		assert.deepEqual(rules("Ide o problém."), []);
	});

	it("flags clause-initial past auxiliaries while leaving present Som tu and nouns alone", () => {
		assert.deepEqual(rules("Som ho videl včera."), ["clitic-order"]);
		assert.equal(checkSlovak("Som ho videl včera.").issues[0]?.fix, "Videl som ho");
		assert.equal(checkSlovak("Som bol doma.").issues[0]?.fix, "Bol som");
		assert.equal(checkSlovak("Check my sentence: Som ho videl.").issues[0]?.fix, "Videl som ho");
		assert.equal(checkSlovak("Can I say Som ho videl včera?").issues[0]?.fix, "Videl som ho");
		for (const ok of ["Som tu.", "Som si istý.", "Si si istý, že chceš skončiť?", "Som nula."]) {
			assert.deepEqual(rules(ok), [], ok);
		}
	});

	it("leaves bude alone: its infinitive can be the subject, or follow modal dať sa", () => {
		for (const ok of [
			"Najlepšie bude zavolať mu.",
			"Lepšie bude prísť skôr.",
			"Najjednoduchšie bude zobrať taxík.",
			"Bude sa to dať opraviť?",
		]) {
			assert.deepEqual(rules(ok), [], ok);
		}
	});

	it("checks dva/dve/dvaja against a gender the dictionary is sure of", () => {
		assert.deepEqual(checkSlovak("Mám dva sestry.", lookup).issues[0]?.fix, "dve sestry");
		assert.deepEqual(rules("Dvaja ženy prišli."), ["numeral-gender"]);
		assert.deepEqual(rules("Mám dve stoly."), ["numeral-gender"]);
		assert.deepEqual(rules("Dve deti sa hrajú."), []);
		assert.deepEqual(rules("Mám dva psy a dvaja bratia prišli."), []);
		assert.deepEqual(rules("Čakal som dve veľké hodiny."), [], "a form with two genders is left alone");
	});

	it("writes -o before mňa, mnou, mne", () => {
		const fixes = (text: string) => checkSlovak(text).issues.map((i) => i.fix);
		assert.deepEqual(fixes("Nejdem bez mňa."), ["bezo mňa"]);
		assert.deepEqual(fixes("Pred mnou stál pes."), ["Predo mnou"]);
		assert.deepEqual(fixes("Poď s mnou a príď k mne."), ["so mnou", "ku mne"]);
		assert.deepEqual(fixes("Čo chceš od mňa?"), ["odo mňa"]);
		assert.deepEqual(fixes("Išli beze mňa."), ["bezo mňa"], "the Czech form");
		for (const ok of [
			"Išiel bezo mňa.",
			"Je to pre mňa.",
			"Hovorili o mne.",
			"Sadni si vedľa mňa.",
			"Pod stolom je pes.",
			"Bol som v. Mne sa to páči.",
		])
			assert.deepEqual(rules(ok), [], ok);
	});

	it("puts the person in the accusative after baví, zaujíma, mrzí", () => {
		const fixes = (text: string) => checkSlovak(text).issues.map((i) => i.fix);
		assert.deepEqual(fixes("Baví mi to."), ["Baví ma"]);
		assert.deepEqual(fixes("To mi nebaví."), ["ma nebaví"]);
		assert.deepEqual(fixes("Zaujíma ti história?"), ["Zaujíma ťa"]);
		assert.deepEqual(fixes("Mi to mrzí."), ["Mrzí ma to"], "the fix never opens the clause with a clitic");
		assert.deepEqual(fixes("Ale mi nebaví."), ["ma nebaví"]);
		for (const ok of [
			"Baví ma to.",
			"Zaujíma ťa to?",
			"Páči sa mi to.",
			"Chutí mi.",
			"Teší ma.",
			"Mrzí ho to.",
			"Povedz mi, baví ťa to?",
			"Prepáč mi, mrzí ma to.",
			"Dal mi to, teší ma to.",
			"Povedz mi baví ťa to?",
		])
			assert.deepEqual(rules(ok), [], ok);
	});

	it("counts plural-only nouns with dvoje, troje, štvoro", () => {
		assert.deepEqual(
			checkSlovak("Máme dve dvere a tri nohavice.").issues.map((i) => i.fix),
			["dvoje dvere", "troje nohavice"],
		);
		assert.deepEqual(rules("Kúpil som štyri okuliare."), ["plural-only-numeral"]);
		assert.equal(checkSlovak("Kúpil som štyri okuliare.").issues[0]?.fix, undefined, "štvoro needs the genitive");
		for (const ok of ["Máme dvoje dvere.", "Mám dve hodinky voľna.", "Dva stoly stoja pri dverách."])
			assert.deepEqual(rules(ok), [], ok);
	});

	it("knows darovať, prežiť and zmestiť are perfective", () => {
		assert.deepEqual(rules("Budem mu darovať knihu."), ["budem-perfective"]);
		assert.deepEqual(rules("Budem mu dávať knihy."), []);
	});

	it("catches the tutor's own slip, but not a quote of the learner or a contrast", () => {
		assert.match(ownReplyNote("Odišli bez mňa.", "How do I say they left without me?")!, /bez mňa → bezo mňa/);
		assert.equal(ownReplyNote("You wrote *s mnou*; say *so mnou*.", "Poď s mnou."), null);
		assert.equal(ownReplyNote("Careful: *s mnou* is wrong, it is *so mnou*.", "Is s mnou right?"), null);
		assert.equal(ownReplyNote("Not *bez mňa* but *bezo mňa*.", "What is without me?"), null);
		assert.equal(ownReplyNote("Pôjdeš so mnou?", "Ahoj"), null);
		assert.equal(ownReplyNote("To je řeka.", "?"), null, "a rule with no single fix is left to the model");
	});

	it("does not take the right form elsewhere in the reply as a contrast", () => {
		const reply = 'Bezo mňa = "without me". The same happens with mnou: bezo mnou = "without me".';
		assert.match(ownReplyNote(reply, "How do I say without me?")!, /bezo mnou → bezo mňa/);
		assert.equal(ownReplyNote("Not *bezo mnou*: say *bezo mňa*.", "?"), null);
		assert.match(
			ownReplyNote("You can say `say: bezo mňa` or `say: bezo mnou` (without me).", "?")!,
			/bezo mnou → bezo mňa/,
			"the say: tag and a plain 'or' mark nothing wrong",
		);
	});

	it("knows the one case a preposition takes with ja", () => {
		const fixes = (text: string) => checkSlovak(text).issues.map((i) => `${i.rule}: ${i.fix}`);
		assert.deepEqual(fixes("Odišli bezo mnou."), ["preposition-case: bezo mňa"]);
		assert.deepEqual(fixes("Odišli bez mnou."), ["preposition-case: bezo mňa"]);
		assert.deepEqual(fixes("Poď so mňa."), ["preposition-case: so mnou"]);
		assert.deepEqual(fixes("To je pre mne."), ["preposition-case: pre mňa"]);
		assert.deepEqual(fixes("Príď ku mňa."), ["preposition-case: ku mne"]);
		assert.deepEqual(fixes("Ide zo mnou strach."), ["preposition-case: zo mňa"]);
		for (const ok of [
			"Odišli bezo mňa.",
			"Poď so mnou.",
			"Príď ku mne.",
			"Stál predo mnou.",
			"Postav sa predo mňa.",
			"Hovorili o mne.",
			"Ide zo mňa strach.",
		])
			assert.deepEqual(fixes(ok), [], ok);
	});

	it("vouches for a curated example, and says so first", () => {
		const check = checkSlovak("Nevlastní auto, jazdí len na bicykli.", lookup);
		assert.equal(check.verified, true);
		assert.match(checkerNote(check)!, /verified dictionary example/);
	});

	it("reads the real Slovak lexicon: its curated examples and its noun genders", async () => {
		const { slovakLookup } = await import("../src/agent/lexicon.ts");
		const real = slovakLookup("slovak")!;
		assert.ok(real, "the bundled lexicon loads");
		assert.equal(checkSlovak("Čakali sme na vlak pol hodiny.", real).verified, true);
		assert.equal(
			checkSlovak("Čakali sme na vlak pol hodiny", real).verified,
			true,
			"the final full stop does not matter",
		);
		assert.deepEqual(
			checkSlovak("Mám dva sestry.", real).issues.map((i) => i.fix),
			["dve sestry"],
		);
		assert.deepEqual(checkSlovak("Mám dva psy.", real).issues, []);
		assert.equal(checkSlovak("Jedná sa o problém.", real).issues[0]?.rule, "bohemism");
	});

	it("keeps hľadať and nájsť separate in the dictionary and warns on jednať", async () => {
		const { formatEntry, loadLexicon } = await import("../src/agent/lexicon.ts");
		const lexicon = loadLexicon("slovak")!;
		const hladat = lexicon.bySlug.get("hladat")!;
		const najst = lexicon.bySlug.get("najst")!;
		const jednat = lexicon.bySlug.get("jednat")!;
		assert.ok(!hladat.related.includes("najst"));
		assert.ok(!najst.related.includes("hladat"));
		assert.ok(!formatEntry(hladat).includes("Našiel som knihu."));
		assert.ok(!formatEntry(najst).includes("Hľadám knihu."));
		assert.match(formatEntry(jednat), /jedná sa o/i);
	});

	it("wants a plural past form beside sme, and leaves nouns in -l alone", async () => {
		const { slovakLookup } = await import("../src/agent/lexicon.ts");
		const real = slovakLookup("slovak")!;
		const fixes = (text: string) => checkSlovak(text, real).issues.map((i) => i.fix);
		assert.deepEqual(fixes("Včera čítal sme knihu."), ["čítali sme"]);
		assert.deepEqual(fixes("Včera sme robila úlohu."), ["sme robili"]);
		assert.deepEqual(fixes("Bol sme doma."), ["Boli sme"]);
		assert.deepEqual(fixes("Mohol sme ísť."), [undefined], "-ol forms drop a vowel, so no fix is guessed");
		assert.deepEqual(fixes("Boli sme v hoteli, kde sme hrali."), []);
		assert.deepEqual(fixes("Na gril sme kúpili drevené uhlie."), []);
		assert.deepEqual(fixes("Vy ste čítal."), []);
	});

	it("flags hrdina-type masculine animates taking -ou instead of -om", async () => {
		const { slovakLookup } = await import("../src/agent/lexicon.ts");
		const real = slovakLookup("slovak")!;
		for (const [bad, expectedFix] of [
			["Idem s kolegou.", "kolegom"],
			["Rozprával som sa s turistou.", "turistom"],
			["Stretnutie so starostou.", "starostom"],
			["Hovoril s hrdinou.", "hrdinom"],
		] as const) {
			const issues = checkSlovak(bad, real).issues;
			assert.equal(issues.length, 1, bad);
			assert.equal(issues[0]?.rule, "hrdina-instrumental", bad);
			assert.equal(issues[0]?.fix, expectedFix, bad);
		}
		for (const ok of ["Idem s kolegom.", "S veľkou starosťou.", "Idem so ženou."]) {
			assert.deepEqual(checkSlovak(ok, real).issues, [], ok);
		}
		assert.match(ownReplyNote("Zajtra sa stretnem s kolegou.", "", real) ?? "", /kolegom/);
	});

	it("flags a soft caron on d, t, n, l before e, i, í while skipping phonetics and euro compounds", async () => {
		for (const [bad, expectedFix] of [
			["Prídem o treťej.", "tretej"],
			["Malé ďeťi sa hrajú.", "deti"],
			["Bolo tam ťicho.", "ticho"],
		] as const) {
			const issues = checkSlovak(bad).issues;
			assert.equal(issues[0]?.rule, "soft-caron-before-ei", bad);
			assert.equal(issues[0]?.fix, expectedFix, bad);
		}
		for (const ok of [
			"Prídem o tretej.",
			"Malé deti [ďeťi] sa hrajú.",
			"Píšeme ticho [ťicho].",
			"Mám dvadsaťeurovú bankovku.",
		]) {
			assert.deepEqual(rules(ok), [], ok);
		}
		assert.match(ownReplyNote("Prídem o treťej.", "") ?? "", /tretej/);
	});

	it("has zero false positives for new rules across the lexicon forms and reference chapters", async () => {
		const fs = await import("node:fs");
		const path = await import("node:path");
		const { loadLexicon, slovakLookup } = await import("../src/agent/lexicon.ts");
		const lexicon = loadLexicon("slovak")!;
		const real = slovakLookup("slovak")!;
		for (const entry of lexicon.entries) {
			for (const word of [entry.lemma ?? entry.sk ?? "", ...(entry.forms ?? [])]) {
				if (!word) continue;
				const newIssues = checkSlovak(word, real).issues.filter(
					(issue) => issue.rule === "hrdina-instrumental" || issue.rule === "soft-caron-before-ei",
				);
				assert.deepEqual(newIssues, [], `unexpected hit on lexicon form ${word}`);
			}
		}
		const refDir = ".claude/skills/slovak-language/references";
		for (const file of fs.readdirSync(refDir).filter((name) => name.endsWith(".md"))) {
			const text = fs.readFileSync(path.join(refDir, file), "utf8");
			const newIssues = checkSlovak(text, real).issues.filter(
				(issue) => issue.rule === "hrdina-instrumental" || issue.rule === "soft-caron-before-ei",
			);
			assert.deepEqual(newIssues, [], `unexpected hit in ${file}: ${JSON.stringify(newIssues)}`);
		}
	});

	it("has nothing to say about a sentence it cannot judge", () => {
		assert.equal(checkerNote(checkSlovak("Hlavnými aktérmi príbehu sú dve deti.", lookup)), null);
	});
});
