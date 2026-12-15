import type { Creator, ScannedVideo } from "../../src/core/discover.ts";
import type { StoryToken } from "../../src/core/reading.ts";
import type { VideoRecord } from "../../src/core/watch.ts";
import type { PrepRecord } from "../../src/core/watch-prep.ts";
import type { SectionsRecord } from "../../src/core/watch-sections.ts";

export const FIXTURE_YOUTUBE_ID = "skVlog00001";
export const FIXTURE_TIKTOK_ID = "tt_7412345678901234567";
export const FIXTURE_FAILED_ID = "skErr000002";

export const FIXTURE_MP4_BASE64 =
	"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";

export const FIXTURE_JPG_BASE64 =
	"/9j/4AAQSkZJRgABAgAAAQABAAD//gAPTGF2YzYxLjMuMTAwAP/bAEMACBQUFxQXGxsbGxsbIB4gISEhICAgICEhISQkJCoqKiQkJCEhJCQoKCoqLi8uKysqKy8vMjIyPDw5OUZGSFZWZ//EAE0AAQEAAAAAAAAAAAAAAAAAAAAGAQEBAQAAAAAAAAAAAAAAAAAABAYQAQAAAAAAAAAAAAAAAAAAAAARAQAAAAAAAAAAAAAAAAAAAAD/wAARCABAAEADASIAAhEAAxEA/9oADAMBAAIRAxEAPwCZAUM6AAAAAAAAAAAAAAAAAAAAAAAAAAAAAA//2Q==";

function tokenizeFixture(
	sentence: string,
	glossary: Record<string, { lemma: string; gloss: string; fresh?: boolean }>,
): StoryToken[] {
	return sentence
		.split(/(\p{L}+|\s+)/u)
		.filter((part) => part !== "")
		.map((part): StoryToken => {
			if (!/\p{L}/u.test(part)) return { text: part, word: false };
			const hit = glossary[part.toLocaleLowerCase("sk-SK")];
			if (!hit) return { text: part, word: true };
			return {
				text: part,
				word: true,
				lemma: hit.lemma,
				gloss: hit.gloss,
				...(hit.fresh ? { fresh: true } : {}),
			};
		});
}

const SLOVAK_GLOSSARY: Record<string, { lemma: string; gloss: string; fresh?: boolean }> = {
	ahoj: { lemma: "ahoj", gloss: "hi" },
	dnes: { lemma: "dnes", gloss: "today" },
	ideme: { lemma: "ísť", gloss: "we are going" },
	na: { lemma: "na", gloss: "to; for" },
	trh: { lemma: "trh", gloss: "market", fresh: true },
	v: { lemma: "v", gloss: "in" },
	bratislave: { lemma: "Bratislava", gloss: "Bratislava" },
	ráno: { lemma: "ráno", gloss: "morning" },
	je: { lemma: "byť", gloss: "is" },
	tu: { lemma: "tu", gloss: "here" },
	čerstvý: { lemma: "čerstvý", gloss: "fresh", fresh: true },
	chlieb: { lemma: "chlieb", gloss: "bread" },
	a: { lemma: "a", gloss: "and" },
	káva: { lemma: "káva", gloss: "coffee" },
	koľko: { lemma: "koľko", gloss: "how much" },
	stojí: { lemma: "stáť", gloss: "costs" },
	tento: { lemma: "tento", gloss: "this" },
	syr: { lemma: "syr", gloss: "cheese" },
	tri: { lemma: "tri", gloss: "three" },
	eurá: { lemma: "euro", gloss: "euros" },
	prosím: { lemma: "prosím", gloss: "please" },
	vezmem: { lemma: "vziať", gloss: "I will take", fresh: true },
	si: { lemma: "si", gloss: "for myself" },
	aj: { lemma: "aj", gloss: "also" },
	jablká: { lemma: "jablko", gloss: "apples" },
	výborne: { lemma: "výborne", gloss: "great" },
	ďakujem: { lemma: "ďakujem", gloss: "thank you" },
	pekný: { lemma: "pekný", gloss: "nice" },
	deň: { lemma: "deň", gloss: "day" },
	pozerám: { lemma: "pozerať", gloss: "I watch" },
	staré: { lemma: "starý", gloss: "old" },
	mesto: { lemma: "mesto", gloss: "town; city" },
	vlak: { lemma: "vlak", gloss: "train" },
	prichádza: { lemma: "prichádzať", gloss: "arrives", fresh: true },
	o: { lemma: "o", gloss: "at" },
	piatej: { lemma: "piaty", gloss: "five (o'clock)" },
	voda: { lemma: "voda", gloss: "water" },
	studená: { lemma: "studený", gloss: "cold" },
};

const YOUTUBE_LINES = [
	{
		start: 0,
		end: 3.1,
		sk: "Ahoj, dnes ideme na trh v Bratislave.",
		en: "Hi, today we are going to the market in Bratislava.",
	},
	{
		start: 3.1,
		end: 6.4,
		sk: "Ráno je tu čerstvý chlieb a káva.",
		en: "In the morning there is fresh bread and coffee here.",
	},
	{ start: 6.4, end: 9.2, sk: "Koľko stojí tento syr?", en: "How much does this cheese cost?" },
	{ start: 9.2, end: 11.8, sk: "Tri eurá, prosím.", en: "Three euros, please." },
	{ start: 11.8, end: 15.1, sk: "Vezmem si aj jablká.", en: "I will take apples too." },
	{ start: 15.1, end: 18.0, sk: "Výborne, ďakujem a pekný deň!", en: "Great, thank you and have a nice day!" },
];

const TIKTOK_LINES = [
	{ start: 0, end: 1.0, sk: "Pozerám staré mesto v Bratislave.", en: "I am looking at the Old Town in Bratislava." },
	{ start: 1.0, end: 2.0, sk: "Ráno je tu čerstvý chlieb.", en: "In the morning there is fresh bread here." },
	{ start: 2.0, end: 3.0, sk: "Vlak prichádza o piatej.", en: "The train arrives at five." },
];

const FAILED_LINES = [
	{ start: 0, end: 3.0, sk: "Dnes je voda studená.", en: "" },
	{ start: 3.0, end: 6.0, sk: "Vlak prichádza o piatej.", en: "" },
	{ start: 6.0, end: 9.0, sk: "Ideme na trh v Bratislave.", en: "" },
	{ start: 9.0, end: 12.0, sk: "Ďakujem a pekný deň!", en: "" },
];

export function buildWatchFixtures(now: Date = new Date()): {
	videos: VideoRecord[];
	prep: PrepRecord;
	sections: SectionsRecord;
	creators: Creator[];
	scans: Record<string, ScannedVideo>;
} {
	const createdYoutube = new Date(now.getTime() - 3 * 86_400_000).toISOString();
	const createdTiktok = new Date(now.getTime() - 2 * 86_400_000).toISOString();
	const createdFailed = new Date(now.getTime() - 86_400_000).toISOString();

	const youtubeSegments = YOUTUBE_LINES.map((line, index) => ({
		i: index,
		start: line.start,
		end: line.end,
		sk: line.sk,
		en: line.en,
		tokens: tokenizeFixture(line.sk, SLOVAK_GLOSSARY),
	}));

	const youtubeVideo: VideoRecord = {
		id: FIXTURE_YOUTUBE_ID,
		lang: "sk",
		url: `https://www.youtube.com/watch?v=${FIXTURE_YOUTUBE_ID}`,
		title: "Ráno na trhu v Bratislave",
		channel: "Slovak Everyday",
		channelId: "UCfixtureSlovak00000001",
		durationSec: 18,
		source: { kind: "captions", trackLang: "sk", via: "test" },
		level: "A2",
		createdAt: createdYoutube,
		segments: youtubeSegments,
		questions: [
			{
				kind: "recall",
				q: "Čo je ráno na trhu?",
				options: ["Čerstvý chlieb a káva", "Len studená voda", "Nový vlak"],
				answer: 0,
			},
			{
				kind: "recall",
				q: "Koľko stojí syr?",
				options: ["Jedno euro", "Tri eurá", "Desať eur"],
				answer: 1,
			},
		],
		preTeach: [
			{
				lemma: "trh",
				gloss: "market",
				count: 1,
				at: 0,
				example: YOUTUBE_LINES[0]!.sk,
			},
			{
				lemma: "čerstvý",
				gloss: "fresh",
				count: 1,
				at: 1,
				example: YOUTUBE_LINES[1]!.sk,
			},
		],
		coverage: 0.91,
		expected: 0.94,
		wordCount: 31,
		unknownCount: 3,
		usage: { model: "fixture:watch", steps: [] },
		translatedBy: "model",
	};

	const tiktokVideo: VideoRecord = {
		id: FIXTURE_TIKTOK_ID,
		lang: "sk",
		url: `https://www.tiktok.com/@bratislava_daily/video/${FIXTURE_TIKTOK_ID.slice(3)}`,
		title: "Ranná prechádzka cez Staré Mesto",
		channel: "@bratislava_daily",
		durationSec: 3,
		source: { kind: "transcription", trackLang: "sk", via: "test" },
		level: "A2",
		createdAt: createdTiktok,
		segments: TIKTOK_LINES.map((line, index) => ({
			i: index,
			start: line.start,
			end: line.end,
			sk: line.sk,
			en: line.en,
			tokens: tokenizeFixture(line.sk, SLOVAK_GLOSSARY),
		})),
		questions: [
			{
				kind: "recall",
				q: "Kedy prichádza vlak?",
				options: ["O tretej", "O piatej", "Večer"],
				answer: 1,
			},
		],
		preTeach: [
			{
				lemma: "prichádzať",
				gloss: "to arrive",
				count: 1,
				at: 2,
				example: TIKTOK_LINES[2]!.sk,
			},
		],
		coverage: 0.93,
		expected: 0.95,
		wordCount: 15,
		unknownCount: 2,
		usage: { model: "fixture:watch", steps: [] },
		translatedBy: "model",
	};

	const failedVideo: VideoRecord = {
		id: FIXTURE_FAILED_ID,
		lang: "sk",
		url: `https://www.youtube.com/watch?v=${FIXTURE_FAILED_ID}`,
		title: "Vlak do Bratislavy (untranslated fixture)",
		channel: "Cesty po Slovensku",
		channelId: "UCfixtureSlovak00000002",
		durationSec: 12,
		source: { kind: "auto-captions", trackLang: "sk", via: "test" },
		level: "A2",
		createdAt: createdFailed,
		segments: FAILED_LINES.map((line, index) => ({
			i: index,
			start: line.start,
			end: line.end,
			sk: line.sk,
			en: line.en,
			tokens: tokenizeFixture(line.sk, SLOVAK_GLOSSARY),
		})),
		questions: [],
		preTeach: [],
		coverage: 0.89,
		expected: 0.92,
		wordCount: 16,
		unknownCount: 2,
		usage: { model: "fixture:watch", steps: [] },
		translatedBy: "none",
		untranslated: FAILED_LINES.length,
		translationError: "OpenAI (gpt-5.4-mini): 401 Invalid API key — check Settings → API keys",
	};

	const prep: PrepRecord = {
		videoId: FIXTURE_YOUTUBE_ID,
		level: "A2",
		createdAt: createdYoutube,
		model: "fixture:watch",
		about: "A short morning walk through a Bratislava market buying cheese, bread, and apples.",
		parts: [
			{ from: 0, to: 1, what: "The speaker arrives at the market and describes fresh bread and coffee." },
			{ from: 2, to: 3, what: "They ask how much the cheese costs and hear the price." },
			{ from: 4, to: 5, what: "They add apples to the order and say goodbye." },
		],
		keys: [
			{ at: 0, token: 4, span: 1, text: "trh", why: "market", lemma: "trh", gloss: "market" },
			{ at: 1, token: 3, span: 1, text: "čerstvý", why: "fresh", lemma: "čerstvý", gloss: "fresh" },
			{ at: 4, token: 0, span: 1, text: "Vezmem", why: "I will take", lemma: "vziať", gloss: "I will take" },
		],
		summary: [
			{
				sk: "Ráno ideme na trh.",
				en: "In the morning we go to the market.",
				tokens: tokenizeFixture("Ráno ideme na trh.", SLOVAK_GLOSSARY),
			},
			{
				sk: "Kúpime syr a jablká.",
				en: "We buy cheese and apples.",
				tokens: tokenizeFixture("Kúpime syr a jablká.", SLOVAK_GLOSSARY),
			},
			{
				sk: "Potom povieme ďakujem.",
				en: "Then we say thank you.",
				tokens: tokenizeFixture("Potom povieme ďakujem.", SLOVAK_GLOSSARY),
			},
		],
		summaryKnown: 0.92,
		summaryExpected: 0.96,
		drafts: 1,
		linesShown: youtubeSegments.length,
		usage: { model: "fixture:watch", steps: [] },
	};

	const sections: SectionsRecord = {
		videoId: FIXTURE_YOUTUBE_ID,
		level: "A2",
		createdAt: createdYoutube,
		model: "fixture:watch",
		sections: [
			{
				from: 0,
				to: 4,
				title: "Buying cheese and apples",
				why: "Everyday market phrasing with prices and polite requests.",
				focus: [
					{ at: 0, token: 4, word: "trh", lemma: "trh", gloss: "market" },
					{ at: 1, token: 3, word: "čerstvý", lemma: "čerstvý", gloss: "fresh" },
					{ at: 4, token: 0, word: "Vezmem", lemma: "vziať", gloss: "I will take" },
				],
			},
		],
		linesShown: youtubeSegments.length,
		usage: { model: "fixture:watch", steps: [] },
	};

	const creatorNames = [
		["UCfixtureSlovak00000001", "Slovak Everyday", "@slovakeveryday"],
		["UCfixtureSlovak00000002", "Cesty po Slovensku", "@cestyposlovensku"],
		["UCfixtureSlovak00000003", "Bratislava Ráno", "@bratislavarano"],
		["UCfixtureSlovak00000004", "Kuchyňa na Trhu", "@kuchynanatruhu"],
		["UCfixtureSlovak00000005", "Tatry Pešo", "@tatrypeso"],
		["UCfixtureSlovak00000006", "Hovoríme Pomaly", "@hovorimepomaly"],
		["UCfixtureSlovak00000007", "Košice Dnes", "@kosicednes"],
		["UCfixtureSlovak00000008", "Káva a Knihy", "@kavaaknihy"],
		["UCfixtureSlovak00000009", "Žilina Vlakom", "@zilinavlakom"],
		["UCfixtureSlovak00000010", "Slovenské Príbehy", "@slovenskepribehy"],
	] as const;

	const creators: Creator[] = creatorNames.map(([id, name, handle], index) => ({
		id,
		name,
		handle,
		addedAt: new Date(now.getTime() - (10 - index) * 86_400_000).toISOString(),
		from: "link",
	}));

	const scans: Record<string, ScannedVideo> = {
		skPick00001: {
			id: "skPick00001",
			title: "Ako objednať kávu v Bratislave",
			channelId: "UCfixtureSlovak00000001",
			channel: "Slovak Everyday",
			durationSec: 340,
			publishedAt: createdYoutube,
			scannedAt: createdFailed,
			tracks: ["sk"],
			spoken: "yes",
			titleShare: 1,
			trackLang: "sk",
			captionKind: "captions",
			coverage: 0.94,
			expected: 0.96,
			wordCount: 510,
			unknownCount: 14,
			level: "A2",
			measuredAt: createdFailed,
			wordsPerMin: 132,
			sources: ["creator"],
		},
		skPick00002: {
			id: "skPick00002",
			title: "Víkend v Tatrách bez auta",
			channelId: "UCfixtureSlovak00000005",
			channel: "Tatry Pešo",
			durationSec: 495,
			publishedAt: createdTiktok,
			scannedAt: createdFailed,
			tracks: ["sk"],
			spoken: "yes",
			titleShare: 1,
			trackLang: "sk",
			captionKind: "captions",
			coverage: 0.88,
			expected: 0.91,
			wordCount: 720,
			unknownCount: 38,
			level: "A2",
			measuredAt: createdFailed,
			wordsPerMin: 145,
			sources: ["creator"],
		},
	};

	return { videos: [youtubeVideo, tiktokVideo, failedVideo], prep, sections, creators, scans };
}
