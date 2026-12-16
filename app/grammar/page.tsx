import { GrammarAtlas, type GrammarTab } from "@/components/grammar/atlas";
import { CaseTable } from "@/components/grammar/case-table";
import { activeLanguage, activePronounReference, lookupGrammarWords, progressStore } from "@/src/server";
import { activeCourse, caseTable, grammarAtlas } from "@/src/core";

export const metadata = { title: "Grammar" };

export const dynamic = "force-dynamic";

const TABS: readonly GrammarTab[] = ["cases", "pronouns", "lookup"];

export default async function GrammarRoute({
	searchParams,
}: {
	searchParams: Promise<{ tab?: string; word?: string }>;
}) {
	const course = activeCourse();
	const language = activeLanguage();
	const { tab, word } = await searchParams;
	const initialTab = TABS.find((candidate) => candidate === tab) ?? (word ? "lookup" : "cases");

	let units = {};
	try {
		units = progressStore.read().units;
	} catch {
		units = {};
	}

	let initialLookup: ReturnType<typeof lookupGrammarWords>["items"] = [];
	try {
		initialLookup = lookupGrammarWords({ slug: word }).items;
	} catch {
		initialLookup = [];
	}

	let pronouns = null;
	try {
		pronouns = activePronounReference();
	} catch {
		pronouns = null;
	}

	if (course) {
		return (
			<CaseTable
				key={language.id}
				rows={caseTable(course, units)}
				languageId={language.id}
				initialTab={initialTab}
				initialWord={word}
				initialLookup={initialLookup}
				pronouns={pronouns}
			/>
		);
	}

	let cells = null;
	try {
		cells = grammarAtlas(units);
	} catch {
		cells = null;
	}
	return (
		<GrammarAtlas
			key={language.id}
			initial={cells}
			initialTab={initialTab}
			initialWord={word}
			initialLookup={initialLookup}
			pronouns={pronouns}
		/>
	);
}
