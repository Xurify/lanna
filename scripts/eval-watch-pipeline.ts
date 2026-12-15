import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createFauxCore, fauxAssistantMessage } from "@earendil-works/pi-ai";
import type { Creator, ScannedVideo } from "../src/core/discover.ts";
import type { CaptionCue } from "../src/core/watch.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

interface ExpectedSpeakerPair {
	before: string;
	after: string;
}

interface ExpectedIntactToken {
	brokenPattern: RegExp;
	expected: string;
}

interface ExpectedAbbreviation {
	tailPattern: RegExp;
	label: string;
}

interface CaptionFixture {
	id: string;
	lang: "sk" | "ru" | "et";
	platform: "youtube" | "tiktok";
	format: "vtt" | "json3" | "xml";
	raw: string;
	expectedSpeakerPairs: ExpectedSpeakerPair[];
	expectedIntactTokens: ExpectedIntactToken[];
	expectedAbbreviations: ExpectedAbbreviation[];
	allowedSingleWordExclamations?: string[];
	forbiddenNoisePatterns?: RegExp[];
}

interface FixtureDefectReport {
	id: string;
	lang: string;
	platform: string;
	segmentCount: number;
	oversizedLines: number;
	brokenMidWordSplits: number;
	orphanedFragments: number;
	missedSpeakerTurns: number;
	duplicateRollingOverlaps: number;
	totalDefects: number;
	details: string[];
}

interface LatencyStats {
	runs: number;
	p50Ms: number;
	p95Ms: number;
	meanMs: number;
}

interface PollAuditReport {
	discoverPollIntervals: number;
	watchPlayerPollIntervals: number;
	idleRequestsIn30s: number;
	activeRefreshRequestsIn30s: number;
	usesServerEventsPush: boolean;
	details: string[];
}

export interface WatchEvalReport {
	defects: {
		total: number;
		oversizedLines: number;
		brokenMidWordSplits: number;
		orphanedFragments: number;
		missedSpeakerTurns: number;
		duplicateRollingOverlaps: number;
		byFixture: FixtureDefectReport[];
	};
	watchPrep: {
		segmentCues: LatencyStats;
		glossAndCoverage: LatencyStats;
		prepareVideoLocal: LatencyStats;
		remeasureBatch: LatencyStats;
	};
	discover: {
		rankPicks: LatencyStats;
		discoverState: LatencyStats;
	};
	polling: PollAuditReport;
}

const CAPTION_FIXTURES: CaptionFixture[] = [
	{
		id: "sk-yt-rolling-vtt",
		lang: "sk",
		platform: "youtube",
		format: "vtt",
		raw: [
			"WEBVTT",
			"Kind: captions",
			"Language: sk",
			"",
			"00:00:00.000 --> 00:00:02.600 align:start position:0%",
			"[Music] Ahojte,<00:00:00.400><c> dnes</c><00:00:00.800><c> sa</c><00:00:01.200><c> pozrieme</c><00:00:01.700><c> na</c><00:00:02.000><c> Brati</c><00:00:02.200><c>slavu</c>",
			"",
			"00:00:02.600 --> 00:00:02.610 align:start position:0%",
			"Ahojte dnes sa pozrieme na Bratislavu",
			" ",
			"",
			"00:00:02.610 --> 00:00:06.100 align:start position:0%",
			"Ahojte dnes sa pozrieme na Bratislavu",
			"ktorá<00:00:03.000><c> má</c><00:00:03.400><c> veľa</c><00:00:03.800><c> zaujímavých</c><00:00:04.500><c> miest,</c><00:00:05.000><c> napr.</c><00:00:05.500><c> hrad.</c>",
			"",
			"00:00:05.400 --> 00:00:09.200 align:start position:0%",
			"zaujímavých miest napr. hrad",
			"[music playing softly in the background] Otvorili<00:00:06.500><c> ho</c><00:00:07.000><c> 15.</c><00:00:07.500><c> mája</c><00:00:08.000><c> pre</c><00:00:08.500><c> všetkých.</c>",
			"",
			"00:00:09.200 --> 00:00:12.800 align:start position:0%",
			"To znamená, t. j. každý návštevník môže prísť (smiech) aj ráno.",
			"",
			"00:00:12.800 --> 00:00:13.100 align:start position:0%",
			"♪",
			"",
			"00:00:13.200 --> 00:00:16.500 align:start position:0%",
			"Na záver si dáme dobrú kávu a koláč v starom meste.",
		].join("\n"),
		expectedSpeakerPairs: [],
		expectedIntactTokens: [{ brokenPattern: /\bBrati\s+slavu\b/i, expected: "Bratislavu" }],
		expectedAbbreviations: [
			{ tailPattern: /\bnapr\.$/, label: "napr." },
			{ tailPattern: /\b15\.$/, label: "15." },
			{ tailPattern: /\bt\.$/, label: "t." },
			{ tailPattern: /\bj\.$/, label: "j." },
		],
		forbiddenNoisePatterns: [/\[music/i, /\(smiech\)/i, /♪/],
	},
	{
		id: "sk-yt-rapid-speakers-json3",
		lang: "sk",
		platform: "youtube",
		format: "json3",
		raw: JSON.stringify({
			events: [
				{
					tStartMs: 0,
					dDurationMs: 4200,
					segs: [
						{ utf8: "Ty" },
						{ utf8: " si", tOffsetMs: 300 },
						{ utf8: " už", tOffsetMs: 600 },
						{ utf8: " bol", tOffsetMs: 900 },
						{ utf8: " v", tOffsetMs: 1200 },
						{ utf8: " Tatrách", tOffsetMs: 1500 },
						{ utf8: " >>", tOffsetMs: 2200 },
					],
				},
				{
					tStartMs: 4200,
					dDurationMs: 2600,
					segs: [
						{ utf8: "Jasné," },
						{ utf8: " minulé", tOffsetMs: 500 },
						{ utf8: " leto", tOffsetMs: 1000 },
						{ utf8: " sme", tOffsetMs: 1400 },
						{ utf8: " tam", tOffsetMs: 1800 },
						{ utf8: " boli.", tOffsetMs: 2200 },
					],
				},
				{
					tStartMs: 6800,
					dDurationMs: 200,
					segs: [{ utf8: ">>" }],
				},
				{
					tStartMs: 7000,
					dDurationMs: 3200,
					segs: [
						{ utf8: "A" },
						{ utf8: " aké", tOffsetMs: 400 },
						{ utf8: " bolo", tOffsetMs: 900 },
						{ utf8: " počasie?", tOffsetMs: 1500 },
						{ utf8: " Výborné,", tOffsetMs: 2100, isSpeakerChange: 1 },
						{ utf8: " svietilo", tOffsetMs: 2500 },
						{ utf8: " slnko.", tOffsetMs: 2900 },
					],
				},
				{
					tStartMs: 10300,
					dDurationMs: 8500,
					segs: [
						{
							utf8: "Pripravili sme pre vás podrobný zoznam všetkých potrebných vecí na dlhú horskú túru do Vysokých Tatier počas jesene.",
						},
					],
				},
			],
		}),
		expectedSpeakerPairs: [
			{ before: "Tatrách", after: "Jasné," },
			{ before: "boli.", after: "A" },
			{ before: "počasie?", after: "Výborné," },
		],
		expectedIntactTokens: [],
		expectedAbbreviations: [],
	},
	{
		id: "ru-yt-dialogue-vtt",
		lang: "ru",
		platform: "youtube",
		format: "vtt",
		raw: [
			"WEBVTT",
			"",
			"00:00:00.000 --> 00:00:04.200",
			"— Привет, как дела в г. Москва",
			"— Хорошо, спасибо, гуляю по ул. Арбат.",
			"",
			"00:00:04.300 --> 00:00:08.800",
			"<v Ведущий>Мы изучаем разные языки, т. е. словацкий и русский</v>",
			"",
			"00:00:08.900 --> 00:00:13.400",
			"<v Гость>Да, напр. моск-",
			"вичи часто ездят в горы и т. д. каждый год.</v>",
			"",
			"00:00:13.500 --> 00:00:15.000",
			"(Аплодисменты)",
			"",
			"00:00:15.100 --> 00:00:19.000",
			"- Ты пойдёшь завтра на лекцию",
			"- Конечно, увидимся утром.",
		].join("\n"),
		expectedSpeakerPairs: [
			{ before: "Москва", after: "Хорошо," },
			{ before: "русский", after: "Да," },
			{ before: "лекцию", after: "Конечно," },
		],
		expectedIntactTokens: [{ brokenPattern: /моск-\s+вичи/i, expected: "москвичи" }],
		expectedAbbreviations: [
			{ tailPattern: /\bг\.$/, label: "г." },
			{ tailPattern: /\bул\.$/, label: "ул." },
			{ tailPattern: /\bт\.$/, label: "т." },
			{ tailPattern: /\bе\.$/, label: "е." },
			{ tailPattern: /\bнапр\.$/, label: "напр." },
		],
		forbiddenNoisePatterns: [/\(Аплодисменты\)/i],
	},
	{
		id: "et-yt-rolling-vtt",
		lang: "et",
		platform: "youtube",
		format: "vtt",
		raw: [
			"WEBVTT",
			"Kind: captions",
			"Language: et",
			"",
			"00:00:00.000 --> 00:00:03.200",
			"<v Saatejuht>Tere<00:00:00.400><c> kõigile,</c><00:00:01.000><c> täna</c><00:00:01.600><c> oleme</c><00:00:02.200><c> Tal</c><00:00:02.500><c>linnas</c>",
			"",
			"00:00:02.700 --> 00:00:06.400",
			"täna oleme Tallinnas ja räägime toidust, nt. leib ja kala",
			"",
			"00:00:06.500 --> 00:00:10.000",
			"[Applause] <v Külaline>Üritus toimub 12. mail vanalinnas, vt. kaarti ja jne. kõik on oodatud.</v>",
			"",
			"00:00:10.000 --> 00:00:10.010",
			"vanalinnas vt. kaarti ja jne. kõik on oodatud.",
			"",
			"00:00:10.200 --> 00:00:12.000",
			"(Muusika)",
			"",
			"00:00:12.200 --> 00:00:15.800",
			"Suur tänu vaatamast ja kohtume järgmisel nädalal.",
		].join("\n"),
		expectedSpeakerPairs: [{ before: "kala", after: "Üritus" }],
		expectedIntactTokens: [{ brokenPattern: /\bTal\s+linnas\b/i, expected: "Tallinnas" }],
		expectedAbbreviations: [
			{ tailPattern: /\bnt\.$/, label: "nt." },
			{ tailPattern: /\b12\.$/, label: "12." },
			{ tailPattern: /\bvt\.$/, label: "vt." },
		],
		forbiddenNoisePatterns: [/\[Applause\]/i, /\(Muusika\)/i],
	},
	{
		id: "sk-tiktok-fast-clip",
		lang: "sk",
		platform: "tiktok",
		format: "vtt",
		raw: [
			"WEBVTT",
			"",
			"00:00:00.000 --> 00:00:02.800",
			"Pozeraj, dnes <i>ne</i>budem doma, idem do kavia-",
			"rne na rohu ulice.",
			"",
			"00:00:02.400 --> 00:00:05.200",
			"idem do kaviarne na rohu ulice >> A môžem ísť s tebou?",
			"",
			"00:00:05.300 --> 00:00:05.500",
			"...",
			"",
			"00:00:05.600 --> 00:00:13.800",
			">> Jasné, poď rýchlo so mnou, lebo práve otvárajú novú pekáreň s čerstvými rožkami a fantastickou kávou hneď vedľa starého námestia v centre mesta.",
		].join("\n"),
		expectedSpeakerPairs: [
			{ before: "ulice", after: "A" },
			{ before: "tebou?", after: "Jasné," },
		],
		expectedIntactTokens: [
			{ brokenPattern: /\bne\s+budem\b/i, expected: "nebudem" },
			{ brokenPattern: /\bkavia-\s+rne\b/i, expected: "kaviarne" },
		],
		expectedAbbreviations: [],
	},
	{
		id: "sk-yt-long-unpunctuated-runon",
		lang: "sk",
		platform: "youtube",
		format: "vtt",
		raw: [
			"WEBVTT",
			"",
			"00:00:00.000 --> 00:00:14.000",
			"dnes sme sa rozhodli že pôjdeme na dlhý výlet vlakom do Košíc kde navštívime staré mesto kaviareň galériu divadlo a potom sa večer vrátime späť domov do Bratislavy na večeru s priateľmi",
		].join("\n"),
		expectedSpeakerPairs: [],
		expectedIntactTokens: [],
		expectedAbbreviations: [],
	},
];

function percentile(values: readonly number[], fraction: number): number {
	if (values.length === 0) return 0;
	const sorted = [...values].sort((left, right) => left - right);
	const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * fraction) - 1));
	return Math.round(sorted[index]! * 100) / 100;
}

function summarizeLatency(samples: readonly number[]): LatencyStats {
	const total = samples.reduce((sum, value) => sum + value, 0);
	return {
		runs: samples.length,
		p50Ms: percentile(samples, 0.5),
		p95Ms: percentile(samples, 0.95),
		meanMs: Math.round((total / Math.max(1, samples.length)) * 100) / 100,
	};
}

function normalizeWords(text: string): string[] {
	return text
		.toLowerCase()
		.split(/\s+/)
		.map((word) => word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""))
		.filter(Boolean);
}

function evaluateFixture(
	fixture: CaptionFixture,
	parseCaptions: (raw: string) => CaptionCue[],
	segmentCues: (cues: readonly CaptionCue[]) => Array<{ start: number; end: number; sk: string }>,
): FixtureDefectReport {
	const cues = parseCaptions(fixture.raw);
	const segments = segmentCues(cues);
	const details: string[] = [];

	let oversizedLines = 0;
	let brokenMidWordSplits = 0;
	let orphanedFragments = 0;
	let missedSpeakerTurns = 0;
	let duplicateRollingOverlaps = 0;

	const allowedSingle = new Set((fixture.allowedSingleWordExclamations ?? []).map((item) => item.toLowerCase()));
	const joinedAll = segments.map((segment) => segment.sk).join("\n");

	for (const segment of segments) {
		if (segment.sk.length > 140) {
			oversizedLines += 1;
			details.push(`oversized (${segment.sk.length} chars): "${segment.sk.slice(0, 60)}..."`);
		}
		const words = segment.sk.split(/\s+/).filter(Boolean);
		const hasAlnum = /[\p{L}\p{N}]/u.test(segment.sk);
		if (!hasAlnum) {
			orphanedFragments += 1;
			details.push(`pure-punctuation orphan: "${segment.sk}"`);
		} else if (words.length === 1 && !allowedSingle.has(words[0]!.toLowerCase())) {
			orphanedFragments += 1;
			details.push(`orphaned 1-word fragment: "${segment.sk}"`);
		}
		for (const abbrev of fixture.expectedAbbreviations) {
			if (abbrev.tailPattern.test(segment.sk)) {
				brokenMidWordSplits += 1;
				details.push(`abbreviation split (${abbrev.label}): "${segment.sk}"`);
			}
		}
		for (const noise of fixture.forbiddenNoisePatterns ?? []) {
			if (noise.test(segment.sk)) {
				duplicateRollingOverlaps += 1;
				details.push(`leaked sound tag (${noise.source}): "${segment.sk}"`);
			}
		}
	}

	for (const intact of fixture.expectedIntactTokens) {
		if (intact.brokenPattern.test(joinedAll)) {
			brokenMidWordSplits += 1;
			details.push(`broken mid-word split (expected "${intact.expected}")`);
		}
	}

	for (const pair of fixture.expectedSpeakerPairs) {
		const sameSegment = segments.find((segment) => {
			const beforeIndex = segment.sk.indexOf(pair.before);
			const afterIndex = segment.sk.indexOf(pair.after);
			return beforeIndex >= 0 && afterIndex > beforeIndex;
		});
		if (sameSegment) {
			missedSpeakerTurns += 1;
			details.push(`missed speaker turn (${pair.before} | ${pair.after}) in "${sameSegment.sk}"`);
		}
	}

	const allNormalized = segments.map((segment) => normalizeWords(segment.sk));
	const flatWords = allNormalized.flat();
	for (let index = 0; index < flatWords.length - 5; index += 1) {
		const ngram = flatWords.slice(index, index + 3).join(" ");
		const lookaheadEnd = Math.min(flatWords.length - 3, index + 12);
		for (let other = index + 3; other <= lookaheadEnd; other += 1) {
			if (flatWords.slice(other, other + 3).join(" ") === ngram) {
				duplicateRollingOverlaps += 1;
				details.push(`duplicate rolling phrase ("${ngram}") near word ${other}`);
				index = other + 2;
				break;
			}
		}
	}

	const totalDefects =
		oversizedLines + brokenMidWordSplits + orphanedFragments + missedSpeakerTurns + duplicateRollingOverlaps;
	return {
		id: fixture.id,
		lang: fixture.lang,
		platform: fixture.platform,
		segmentCount: segments.length,
		oversizedLines,
		brokenMidWordSplits,
		orphanedFragments,
		missedSpeakerTurns,
		duplicateRollingOverlaps,
		totalDefects,
		details,
	};
}

function buildSyntheticLongTranscript(lineCount: number): CaptionCue[] {
	const baseSentences = [
		"Ahojte, dnes ideme ráno na trh v Bratislave kúpiť čerstvý chlieb a kávu.",
		"Na námestí je už veľa ľudí, lebo dnes je pekné slnečné počasie.",
		"Koľko stojí tento domáci syr a tie červené jablká z neďalekej dediny?",
		"Prosím, vezmem si pol kila syra, dva koláče a ešte čerstvé mlieko.",
		"Potom pôjdeme električkou do starého mesta, kde sa stretneme s priateľmi.",
		"Moja obľúbená kaviareň pri dóme má výborné espresso aj sladké zákusky.",
		"Poobede sa prejdeme popri Dunaji a pozrieme si výstavu v miestnej galérii.",
		"Večer prichádza vlak z Košíc o piatej, takže musíme prísť na stanicu včas.",
		"Keď cestujeme po Slovensku, vždy radi ochutnáme tradičné bryndzové halušky.",
		"Nezabudnite si pozrieť rozvrh dopravy, napr. električky chodia každých päť minút.",
		"Na konci týždňa plánujeme výlet do Vysokých Tatier, t. j. na Štrbské Pleso.",
		"Ďakujem veľmi pekne, že ste dnes pozerali toto video, a vidíme sa nabudúce.",
	];
	const inflectedTail = [
		"kaviarničkách",
		"reštauráciách",
		"električkami",
		"cestovateľmi",
		"nepochopiteľné",
		"zaujímavejšie",
		"pripraveného",
		"najkrajšími",
		"bratislavských",
		"vysokohorských",
		"každodenného",
		"neobyčajnými",
	];
	const cues: CaptionCue[] = [];
	let start = 0;
	for (let index = 0; index < lineCount; index += 1) {
		const base = baseSentences[index % baseSentences.length]!;
		const tail = inflectedTail[index % inflectedTail.length]!;
		const variant = index < 48 ? `${base.slice(0, -1)} v ${tail}${index % 7}.` : base;
		const dur = 3.2;
		cues.push({ start, dur, text: variant });
		start += dur;
	}
	return cues;
}

function buildDiscoverCatalog(creatorCount: number, scanCount: number, now: Date) {
	const creators: Creator[] = [];
	for (let index = 0; index < creatorCount; index += 1) {
		const id = `UC${String(index + 1).padStart(22, "0")}`;
		creators.push({
			id,
			name: `Slovak Creator ${index + 1}`,
			handle: `@creator_${index + 1}`,
			addedAt: new Date(now.getTime() - (creatorCount - index) * 86_400_000).toISOString(),
			from: "link",
		});
	}
	const scans: Record<string, ScannedVideo> = {};
	for (let index = 0; index < scanCount; index += 1) {
		const id = `vid${String(index).padStart(8, "0")}`;
		const creator = creators[index % creatorCount]!;
		const skip = index % 17 === 0 ? ("too-long" as const) : index % 23 === 0 ? ("no-captions" as const) : undefined;
		const publishedAt = new Date(now.getTime() - (index % 90) * 86_400_000).toISOString();
		scans[id] = {
			id,
			title: `Slovenské video ${index + 1} o živote v meste`,
			channelId: creator.id,
			channel: creator.name,
			durationSec: skip === "too-long" ? 6200 : 180 + (index % 1500),
			publishedAt,
			scannedAt: new Date(now.getTime() - (index % 5) * 3_600_000).toISOString(),
			tracks: index % 3 === 0 ? ["sk"] : ["sk:asr"],
			spoken: index % 11 === 0 ? "unsure" : "yes",
			titleShare: 0.92,
			...(skip ? { skip } : {}),
			trackLang: "sk",
			captionKind: index % 3 === 0 ? "captions" : "auto-captions",
			coverage: Math.round((0.72 + ((index * 17) % 27) / 100) * 1000) / 1000,
			expected: 0.94,
			wordCount: 450 + (index % 900),
			unknownCount: 8 + (index % 45),
			level: "A2",
			measuredAt: now.toISOString(),
			wordsPerMin: 25 + (index % 150),
			sources: index % 4 === 0 ? ["creator", "history"] : ["creator"],
		};
	}
	return { creators, scans };
}

async function auditPollingBehavior(): Promise<PollAuditReport> {
	const useDiscoverSource = fs.readFileSync(path.join(ROOT, "components", "watch", "use-discover.ts"), "utf-8");
	const watchPlayerSource = fs.readFileSync(path.join(ROOT, "components", "watch", "watch-player.tsx"), "utf-8");
	const details: string[] = [];

	const discoverIntervals = [...useDiscoverSource.matchAll(/setInterval\s*\([\s\S]{0,120}?,\s*(\d+)\s*\)/g)].map(
		(match) => Number(match[1]),
	);
	const discoverIdleTimeouts = [...useDiscoverSource.matchAll(/setTimeout\s*\([\s\S]{0,120}?,\s*(\d+)\s*\)/g)].map(
		(match) => Number(match[1]),
	);
	const watchPlayerFetchPolls = [
		...watchPlayerSource.matchAll(/setInterval\s*\([\s\S]{0,160}(?:fetch\(|load\()[\s\S]{0,120},\s*(\d+)\s*\)/g),
	].map((match) => Number(match[1]));

	const usesServerEventsPush =
		/useNotifyHub|useServerEvent/.test(useDiscoverSource) && /activity-changed/.test(useDiscoverSource);

	let idleRequestsIn30s = 0;
	let activeRefreshRequestsIn30s = 0;

	if (!usesServerEventsPush) {
		for (const intervalMs of discoverIntervals) {
			activeRefreshRequestsIn30s += Math.floor(30_000 / Math.max(250, intervalMs));
			details.push(`use-discover.ts polls /api/watch/discover every ${intervalMs}ms while refreshing`);
		}
		if (/missing[\s\S]{0,240}setTimeout/.test(useDiscoverSource)) {
			idleRequestsIn30s += 1;
			details.push(
				`use-discover.ts fires an idle missing-avatar fetch after ${discoverIdleTimeouts[0] ?? 3500}ms on /watch`,
			);
		}
	} else {
		const { createNotifyHub } = await import("../components/server-events.tsx");
		const { wireDiscoverSync } = await import("../components/watch/use-discover.ts");

		const createVirtualClock = () => {
			let nowMs = 0;
			let nextId = 1;
			const pending = new Map<number, { at: number; callback: () => void }>();
			return {
				clock: {
					setTimeout(callback: () => void, ms: number) {
						const id = nextId++;
						pending.set(id, { at: nowMs + ms, callback });
						return id as unknown as ReturnType<typeof setTimeout>;
					},
					clearTimeout(handle: ReturnType<typeof setTimeout>) {
						pending.delete(handle as unknown as number);
					},
				},
				advanceTo(targetMs: number) {
					while (true) {
						let earliestId: number | null = null;
						let earliestAt = Infinity;
						for (const [id, entry] of pending) {
							if (entry.at <= targetMs && entry.at < earliestAt) {
								earliestAt = entry.at;
								earliestId = id;
							}
						}
						if (earliestId === null) break;
						const next = pending.get(earliestId)!;
						pending.delete(earliestId);
						nowMs = next.at;
						next.callback();
					}
					nowMs = targetMs;
				},
			};
		};

		// 30s idle simulation on /watch (even with missing avatars)
		const idleClock = createVirtualClock();
		const idleHub = createNotifyHub();
		const stopIdle = wireDiscoverSync({
			hub: idleHub,
			isRunning: () => false,
			hasMissingAvatars: () => true,
			onReload: () => {
				idleRequestsIn30s += 1;
			},
			clock: idleClock.clock,
		});
		idleClock.advanceTo(30_000);
		stopIdle();

		// 30s active-refresh simulation with 2 SSE progress/done events (at 4s and 9s)
		const activeClock = createVirtualClock();
		const activeHub = createNotifyHub();
		let refreshRunning = true;
		const stopActive = wireDiscoverSync({
			hub: activeHub,
			isRunning: () => refreshRunning,
			hasMissingAvatars: () => false,
			onReload: () => {
				activeRefreshRequestsIn30s += 1;
			},
			clock: activeClock.clock,
		});
		activeClock.advanceTo(4_000);
		activeHub.dispatch("activity-changed", "{}");
		activeClock.advanceTo(9_000);
		refreshRunning = false;
		activeHub.dispatch("activity-changed", "{}");
		activeClock.advanceTo(30_000);
		stopActive();

		details.push(
			"use-discover.ts uses ServerEventsProvider SSE push with active-job-only fallback (verified over 30s virtual clock)",
		);
	}

	for (const intervalMs of watchPlayerFetchPolls) {
		idleRequestsIn30s += Math.floor(30_000 / Math.max(250, intervalMs));
		activeRefreshRequestsIn30s += Math.floor(30_000 / Math.max(250, intervalMs));
		details.push(`watch-player.tsx polls every ${intervalMs}ms`);
	}

	return {
		discoverPollIntervals: discoverIntervals.length,
		watchPlayerPollIntervals: watchPlayerFetchPolls.length,
		idleRequestsIn30s,
		activeRefreshRequestsIn30s,
		usesServerEventsPush,
		details,
	};
}

export async function runWatchPipelineEval(): Promise<WatchEvalReport> {
	const scratchDir = fs.mkdtempSync(path.join(os.tmpdir(), "lanna-eval-watch-"));
	const previousDataDir = process.env.LANNA_DATA_DIR;
	const previousProfile = process.env.LANNA_PROFILE;
	process.env.LANNA_DATA_DIR = scratchDir;
	process.env.LANNA_PROFILE = "slovak";

	try {
		const watchCore = await import("../src/core/watch.ts");
		const discoverCore = await import("../src/core/discover.ts");
		const watchServer = await import("../src/server/watch.ts");
		const watchGloss = await import("../src/server/watch-gloss.ts");
		const discoverServer = await import("../src/server/discover.ts");
		const { loadLexicon } = await import("../src/agent/lexicon.ts");
		const { knownWords } = await import("../src/server/reading.ts");
		const { discoverStore } = await import("../src/store/discover.ts");
		const { videoStore } = await import("../src/store/videos.ts");

		// 1. Caption segmentation defect eval across Slovak, Russian, Estonian YouTube + TikTok fixtures
		const byFixture = CAPTION_FIXTURES.map((fixture) =>
			evaluateFixture(fixture, watchCore.parseCaptions, watchCore.segmentCues),
		);
		const defectTotals = byFixture.reduce(
			(accumulator, item) => ({
				total: accumulator.total + item.totalDefects,
				oversizedLines: accumulator.oversizedLines + item.oversizedLines,
				brokenMidWordSplits: accumulator.brokenMidWordSplits + item.brokenMidWordSplits,
				orphanedFragments: accumulator.orphanedFragments + item.orphanedFragments,
				missedSpeakerTurns: accumulator.missedSpeakerTurns + item.missedSpeakerTurns,
				duplicateRollingOverlaps: accumulator.duplicateRollingOverlaps + item.duplicateRollingOverlaps,
			}),
			{
				total: 0,
				oversizedLines: 0,
				brokenMidWordSplits: 0,
				orphanedFragments: 0,
				missedSpeakerTurns: 0,
				duplicateRollingOverlaps: 0,
			},
		);

		// 2. Local Watch prepare + coverage scoring latency (warm lexicon, isolated scratch dir)
		const lexicon = loadLexicon("slovak");
		const known = knownWords(lexicon);
		const longCues = buildSyntheticLongTranscript(240);
		const segmentedLines = watchCore.segmentCues(longCues);
		const translations = segmentedLines.map((_, index) => `Translated line ${index + 1}.`);

		// Warmup
		watchCore.segmentCues(longCues);
		watchGloss.glossSegments(segmentedLines, translations, lexicon, known);

		const segmentSamples: number[] = [];
		for (let runIndex = 0; runIndex < 25; runIndex += 1) {
			const started = performance.now();
			watchCore.segmentCues(longCues);
			segmentSamples.push(performance.now() - started);
		}

		const glossCoverageSamples: number[] = [];
		for (let runIndex = 0; runIndex < 25; runIndex += 1) {
			const started = performance.now();
			const segments = watchGloss.glossSegments(segmentedLines, translations, lexicon, known);
			watchCore.videoCoverage(segments);
			watchCore.videoExpected(segments);
			watchCore.pickPreTeach(segments);
			glossCoverageSamples.push(performance.now() - started);
		}

		const prepareSamples: number[] = [];
		for (let runIndex = 0; runIndex < 8; runIndex += 1) {
			const videoId = `evalVid${String(runIndex).padStart(4, "0")}`;
			const chunkCount = Math.ceil(segmentedLines.length / 40);
			const responses = Array.from({ length: chunkCount }, (_, chunkIndex) =>
				fauxAssistantMessage(JSON.stringify({ t: translations.slice(chunkIndex * 40, (chunkIndex + 1) * 40) })),
			);
			const faux = createFauxCore({ tokenSize: { min: 4096, max: 4096 } });
			faux.setResponses(responses);
			const engine = { model: faux.getModel(), streamFn: faux.streamSimple };
			const started = performance.now();
			await watchServer.prepareVideo(`https://www.youtube.com/watch?v=${videoId}`, {
				engine,
				model: "faux:eval",
				questions: false,
				captions: async (id) => ({
					meta: { id, title: `Eval Video ${runIndex}`, channel: "Eval Channel", durationSec: 768 },
					cues: longCues,
					source: { kind: "captions", trackLang: "sk", via: "test" },
				}),
				now: new Date("2026-12-01T10:00:00Z"),
			});
			prepareSamples.push(performance.now() - started);
			videoStore.remove(videoId);
		}

		const sampleRecord = await (async () => {
			const videoId = "remeasVid01";
			const chunkCount = Math.ceil(segmentedLines.length / 40);
			const responses = Array.from({ length: chunkCount }, (_, chunkIndex) =>
				fauxAssistantMessage(JSON.stringify({ t: translations.slice(chunkIndex * 40, (chunkIndex + 1) * 40) })),
			);
			const faux = createFauxCore({ tokenSize: { min: 4096, max: 4096 } });
			faux.setResponses(responses);
			return watchServer.prepareVideo(`https://www.youtube.com/watch?v=${videoId}`, {
				engine: { model: faux.getModel(), streamFn: faux.streamSimple },
				model: "faux:eval",
				questions: false,
				captions: async (id) => ({
					meta: { id, title: "Remeasure Fixture", channel: "Eval Channel", durationSec: 768 },
					cues: longCues,
					source: { kind: "captions", trackLang: "sk", via: "test" },
				}),
				now: new Date("2026-12-01T10:00:00Z"),
			});
		})();

		const remeasureSamples: number[] = [];
		for (let runIndex = 0; runIndex < 15; runIndex += 1) {
			const staleRecord = { ...sampleRecord, measure: 1 };
			const started = performance.now();
			watchServer.remeasureVideo(staleRecord, new Date("2026-12-02T10:00:00Z"));
			remeasureSamples.push(performance.now() - started);
		}

		// 3. Discover feed ranking & state latency (40 creators, 1,200 scanned videos)
		const now = new Date("2026-12-01T12:00:00Z");
		const catalog = buildDiscoverCatalog(40, 1200, now);
		discoverStore.putCreators({ creators: catalog.creators, keepReady: true, refreshedAt: now.toISOString() });
		discoverStore.putScans(catalog.scans);
		const scanList = Object.values(catalog.scans);
		const excludedIds = new Set(scanList.slice(0, 80).map((item) => item.id));

		const rankSamples: number[] = [];
		for (let runIndex = 0; runIndex < 40; runIndex += 1) {
			const started = performance.now();
			discoverCore.rankPicks(scanList, { exclude: excludedIds, now });
			rankSamples.push(performance.now() - started);
		}

		const stateSamples: number[] = [];
		for (let runIndex = 0; runIndex < 30; runIndex += 1) {
			const started = performance.now();
			discoverServer.discoverState(now);
			stateSamples.push(performance.now() - started);
		}

		const polling = await auditPollingBehavior();

		return {
			defects: { ...defectTotals, byFixture },
			watchPrep: {
				segmentCues: summarizeLatency(segmentSamples),
				glossAndCoverage: summarizeLatency(glossCoverageSamples),
				prepareVideoLocal: summarizeLatency(prepareSamples),
				remeasureBatch: summarizeLatency(remeasureSamples),
			},
			discover: {
				rankPicks: summarizeLatency(rankSamples),
				discoverState: summarizeLatency(stateSamples),
			},
			polling,
		};
	} finally {
		if (previousDataDir === undefined) delete process.env.LANNA_DATA_DIR;
		else process.env.LANNA_DATA_DIR = previousDataDir;
		if (previousProfile === undefined) delete process.env.LANNA_PROFILE;
		else process.env.LANNA_PROFILE = previousProfile;
		fs.rmSync(scratchDir, { recursive: true, force: true });
	}
}

function formatReport(report: WatchEvalReport): string {
	const lines: string[] = [];
	lines.push("=== Watch & Discover Pipeline Eval ===");
	lines.push("");
	lines.push(
		`Caption segmentation defects: ${report.defects.total} total ` +
			`(oversized=${report.defects.oversizedLines}, midWord/abbrev=${report.defects.brokenMidWordSplits}, ` +
			`orphans=${report.defects.orphanedFragments}, missedTurns=${report.defects.missedSpeakerTurns}, ` +
			`rollingDup/noise=${report.defects.duplicateRollingOverlaps})`,
	);
	for (const fixture of report.defects.byFixture) {
		lines.push(
			`  - ${fixture.id} [${fixture.lang}/${fixture.platform}]: ${fixture.segmentCount} segs, ${fixture.totalDefects} defects`,
		);
		for (const detail of fixture.details) lines.push(`      * ${detail}`);
	}
	lines.push("");
	lines.push("Watch prep & coverage latency (240 lines / ~2,600 words):");
	lines.push(
		`  - segmentCues:       p50=${report.watchPrep.segmentCues.p50Ms}ms  p95=${report.watchPrep.segmentCues.p95Ms}ms`,
	);
	lines.push(
		`  - gloss+coverage:    p50=${report.watchPrep.glossAndCoverage.p50Ms}ms  p95=${report.watchPrep.glossAndCoverage.p95Ms}ms`,
	);
	lines.push(
		`  - prepareVideoLocal: p50=${report.watchPrep.prepareVideoLocal.p50Ms}ms  p95=${report.watchPrep.prepareVideoLocal.p95Ms}ms`,
	);
	lines.push(
		`  - remeasureVideo:    p50=${report.watchPrep.remeasureBatch.p50Ms}ms  p95=${report.watchPrep.remeasureBatch.p95Ms}ms`,
	);
	lines.push("");
	lines.push("Discover ranking latency (40 creators, 1,200 scans):");
	lines.push(
		`  - rankPicks:         p50=${report.discover.rankPicks.p50Ms}ms  p95=${report.discover.rankPicks.p95Ms}ms`,
	);
	lines.push(
		`  - discoverState:     p50=${report.discover.discoverState.p50Ms}ms  p95=${report.discover.discoverState.p95Ms}ms`,
	);
	lines.push("");
	lines.push("Background polling on /watch (30s window):");
	lines.push(
		`  - SSE push enabled:  ${report.polling.usesServerEventsPush ? "yes" : "no"} ` +
			`(discover setIntervals=${report.polling.discoverPollIntervals}, watch-player poll intervals=${report.polling.watchPlayerPollIntervals})`,
	);
	lines.push(`  - idle 30s HTTP reqs:   ${report.polling.idleRequestsIn30s}`);
	lines.push(`  - active 30s HTTP reqs: ${report.polling.activeRefreshRequestsIn30s}`);
	for (const detail of report.polling.details) lines.push(`      * ${detail}`);
	return lines.join("\n");
}

function isDirectExecution(): boolean {
	if (!process.argv[1]) return false;
	try {
		return fs.realpathSync(fileURLToPath(import.meta.url)) === fs.realpathSync(path.resolve(process.argv[1]));
	} catch {
		return import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
	}
}

if (isDirectExecution()) {
	const asJson = process.argv.includes("--json");
	runWatchPipelineEval()
		.then((report) => {
			console.log(asJson ? JSON.stringify(report, null, 2) : formatReport(report));
		})
		.catch((error: unknown) => {
			console.error(error instanceof Error ? (error.stack ?? error.message) : String(error));
			process.exit(1);
		});
}
