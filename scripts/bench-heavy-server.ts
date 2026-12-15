import { execFileSync, spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CURRENT_CHAT_VERSION, type ChatRecord } from "../src/core/contracts.ts";
import { allUnits } from "../src/core/lesson.ts";
import {
	dayKey,
	entryLemma,
	exampleText,
	type LexiconEntry,
	type ReviewCard,
	type ReviewLogEntry,
} from "../src/core/review.ts";
import type { ReadLogEntry, StoryIndexEntry, StoryRecord } from "../src/core/reading.ts";
import { MEASURE_VERSION, type VideoIndexEntry, type VideoRecord, type WatchLogEntry } from "../src/core/watch.ts";
import type { LessonLogEntry } from "../src/store/corpus.ts";
import type { DayRecord, ProgressRecord } from "../src/store/progress.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const STANDALONE = path.join(ROOT, ".next", "standalone");
const SERVER_PATH = path.join(STANDALONE, "server.js");
const DAY_MS = 86_400_000;
const THREE_YEARS_DAYS = 1095;
const CARD_COUNT = 5000;
const LOG_LINE_COUNT = 60_000;
const CHAT_COUNT = 200;
const STORY_COUNT = 50;
const VIDEO_COUNT = 50;
const KNOWN_WORD_COUNT = 10_000;
const LESSON_LOG_DAYS = 180;

const require = createRequire(import.meta.url);

interface BenchOptions {
	runs: number;
	bootRuns: number;
	useNode: boolean;
	keepData: boolean;
	verifyData: boolean;
	jsonOut: string | null;
}

interface StatSummary {
	p50: number;
	p95: number;
	mean: number;
	min: number;
	max: number;
	samples: number[];
}

interface ProcessMemoryMb {
	rssMb: number;
	peakRssMb: number;
}

interface SeedSummary {
	dataDir: string;
	authFile: string;
	cards: number;
	logLines: number;
	chats: number;
	stories: number;
	videos: number;
	knownWords: number;
	dueCardIds: string[];
	seedMs: number;
}

function parseArgs(argv: readonly string[]): BenchOptions {
	const optionValue = (flag: string): string | undefined => {
		const index = argv.indexOf(flag);
		return index >= 0 ? argv[index + 1] : undefined;
	};
	return {
		runs: Math.max(1, Number(optionValue("--runs") ?? 10)),
		bootRuns: Math.max(1, Number(optionValue("--boot-runs") ?? 10)),
		useNode: argv.includes("--node"),
		keepData: argv.includes("--keep-data"),
		verifyData: argv.includes("--verify-data"),
		jsonOut: optionValue("--json") ?? null,
	};
}

function summarize(values: readonly number[]): StatSummary {
	const sorted = [...values].sort((left, right) => left - right);
	const percentile = (fraction: number) => {
		if (sorted.length === 0) return 0;
		const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * fraction) - 1));
		return sorted[index]!;
	};
	const total = sorted.reduce((accumulator, value) => accumulator + value, 0);
	return {
		p50: round1(percentile(0.5)),
		p95: round1(percentile(0.95)),
		mean: round1(sorted.length ? total / sorted.length : 0),
		min: round1(sorted[0] ?? 0),
		max: round1(sorted[sorted.length - 1] ?? 0),
		samples: values.map(round1),
	};
}

function round1(value: number): number {
	return Math.round(value * 10) / 10;
}

function freePort(): Promise<number> {
	return new Promise((resolve, reject) => {
		const server = net.createServer();
		server.once("error", reject);
		server.listen(0, "127.0.0.1", () => {
			const address = server.address();
			server.close(() => resolve(typeof address === "object" && address ? address.port : 0));
		});
	});
}

function writeJson(filePath: string, payload: unknown): void {
	fs.mkdirSync(path.dirname(filePath), { recursive: true });
	fs.writeFileSync(filePath, JSON.stringify(payload), "utf-8");
}

function httpRequest(
	baseUrl: string,
	route: string,
	options: { method?: "GET" | "POST"; body?: unknown } = {},
): Promise<{ status: number; body: string; durationMs: number }> {
	const target = new URL(route, baseUrl);
	const payload = options.body !== undefined ? JSON.stringify(options.body) : undefined;
	const method = options.method ?? "GET";
	const start = performance.now();
	return new Promise((resolve, reject) => {
		const request = http.request(
			{
				hostname: target.hostname,
				port: target.port,
				path: target.pathname + target.search,
				method,
				headers: payload
					? {
							"content-type": "application/json",
							"content-length": Buffer.byteLength(payload),
						}
					: undefined,
			},
			(response) => {
				const chunks: Buffer[] = [];
				response.on("data", (chunk: Buffer) => chunks.push(chunk));
				response.on("end", () => {
					resolve({
						status: response.statusCode ?? 0,
						body: Buffer.concat(chunks).toString("utf-8"),
						durationMs: performance.now() - start,
					});
				});
			},
		);
		request.on("error", reject);
		request.setTimeout(30_000, () => {
			request.destroy(new Error(`Timeout on ${method} ${route}`));
		});
		if (payload) request.write(payload);
		request.end();
	});
}

function loadElectronWaitUntilUp():
	| ((
			url: string,
			options?: {
				tries?: number;
				intervalMs?: number;
				timeoutMs?: number;
				child?: import("node:child_process").ChildProcess;
			},
	  ) => Promise<boolean>)
	| null {
	const helperPath = path.join(ROOT, "electron", "server-ready.cjs");
	if (!fs.existsSync(helperPath)) return null;
	const helper = require(helperPath) as {
		waitUntilUp?: (
			url: string,
			options?: {
				tries?: number;
				intervalMs?: number;
				timeoutMs?: number;
				child?: import("node:child_process").ChildProcess;
			},
		) => Promise<boolean>;
	};
	return typeof helper.waitUntilUp === "function" ? helper.waitUntilUp : null;
}

function fallbackWaitUntilUp(url: string, tries = 150): Promise<boolean> {
	return new Promise((resolve, reject) => {
		const attempt = (remaining: number) => {
			const request = http.get(url, (response) => {
				response.resume();
				response.once("end", () => resolve(response.statusCode === 200));
			});
			request.on("error", () => {
				if (remaining <= 0) reject(new Error(`server never answered on ${url}`));
				else setTimeout(() => attempt(remaining - 1), 200);
			});
		};
		attempt(tries);
	});
}

function readProcessMemoryMb(pid: number): ProcessMemoryMb {
	if (process.platform === "win32") {
		const output = execFileSync(
			"powershell",
			[
				"-NoProfile",
				"-Command",
				`$process = Get-Process -Id ${pid} -ErrorAction Stop; Write-Output "$($process.WorkingSet64),$($process.PeakWorkingSet64)"`,
			],
			{ encoding: "utf-8", timeout: 10_000 },
		).trim();
		const [workingSet, peakWorkingSet] = output.split(",").map(Number);
		return {
			rssMb: round1((workingSet ?? 0) / (1024 * 1024)),
			peakRssMb: round1((peakWorkingSet ?? 0) / (1024 * 1024)),
		};
	}
	if (process.platform === "linux") {
		const statusText = fs.readFileSync(`/proc/${pid}/status`, "utf-8");
		const vmRssKb = Number(/VmRSS:\s+(\d+)/.exec(statusText)?.[1] ?? 0);
		const vmHwmKb = Number(/VmHWM:\s+(\d+)/.exec(statusText)?.[1] ?? vmRssKb);
		return {
			rssMb: round1(vmRssKb / 1024),
			peakRssMb: round1(vmHwmKb / 1024),
		};
	}
	const output = execFileSync("ps", ["-o", "rss=", "-p", String(pid)], { encoding: "utf-8", timeout: 10_000 }).trim();
	const rssMb = round1(Number(output || 0) / 1024);
	return { rssMb, peakRssMb: rssMb };
}

function seedHeavyProfile(baseTempDir: string): SeedSummary {
	const seedStart = performance.now();
	const dataDir = path.join(baseTempDir, "data");
	const authFile = path.join(baseTempDir, "auth.json");
	const profileDir = path.join(dataDir, "profiles", "slovak");
	const reviewDir = path.join(profileDir, "review");
	const chatsDir = path.join(profileDir, "chats");
	const storiesDir = path.join(profileDir, "stories");
	const mediaDir = path.join(profileDir, "media");
	const discoverDir = path.join(mediaDir, "discover");
	const lessonsDir = path.join(profileDir, "lessons");
	const savedDir = path.join(profileDir, "saved");

	for (const directory of [reviewDir, chatsDir, storiesDir, mediaDir, discoverDir, lessonsDir, savedDir]) {
		fs.mkdirSync(directory, { recursive: true });
	}
	fs.writeFileSync(authFile, "{}\n", "utf-8");
	writeJson(path.join(dataDir, "profile.json"), { active: "slovak" });

	const rawLexicon = JSON.parse(fs.readFileSync(path.join(ROOT, "curriculum", "slovak", "lexicon.json"), "utf-8")) as {
		words: LexiconEntry[];
	};
	const lexiconWords = rawLexicon.words;

	const now = new Date();
	const nowMs = now.getTime();
	const tzOffset = now.getTimezoneOffset();
	const startMs = nowMs - THREE_YEARS_DAYS * DAY_MS;

	const cards: Record<string, ReviewCard> = {};
	const cardList: ReviewCard[] = [];
	const dueCardIds: string[] = [];

	for (let pass = 0; pass < 4 && cardList.length < CARD_COUNT; pass++) {
		for (const entry of lexiconWords) {
			if (cardList.length >= CARD_COUNT) break;
			const examples = entry.examples ?? [];
			const exampleIndex = examples.findIndex((example, idx) => idx >= pass && !example.rejected && example.cloze);
			if (exampleIndex < 0) continue;
			const cardId = `${entry.slug}#${exampleIndex}`;
			if (cards[cardId]) continue;
			const example = examples[exampleIndex]!;
			const index = cardList.length;
			const createdMs = startMs + Math.floor(((nowMs - startMs) * index) / CARD_COUNT);
			const isDueNow = index < 400;
			const isLearning = index >= 400 && index < 650;
			const isNew = index >= 650 && index < 750;
			const isLeech = index < 80;
			const stability = isNew ? 0 : isLearning ? 0.8 + (index % 5) * 0.4 : isLeech ? 3.5 : 14 + (index % 180);
			const difficulty = isLeech ? 8.2 : 4.2 + (index % 40) * 0.1;
			const dueMs = isDueNow
				? nowMs - (400 - index) * 60_000
				: isLearning
					? nowMs + (index - 399) * 180_000
					: nowMs + (1 + (index % 90)) * DAY_MS;
			const lastReviewMs = isNew ? undefined : Math.max(createdMs, Math.min(nowMs - 3600_000, dueMs - DAY_MS));
			const card: ReviewCard = {
				id: cardId,
				slug: entry.slug,
				lemma: entryLemma(entry),
				gloss: entry.en,
				sentence: exampleText(example),
				translation: example.en,
				answer: example.cloze!.answer,
				at: example.cloze!.at,
				state: isNew ? "new" : isLearning ? "learning" : "review",
				...(isNew ? {} : { memory: { stability, difficulty } }),
				due: new Date(dueMs).toISOString(),
				reps: isNew ? 0 : 4 + (index % 18),
				lapses: isLeech ? 3 + (index % 4) : index % 17 === 0 ? 1 : 0,
				...(lastReviewMs ? { lastReview: new Date(lastReviewMs).toISOString() } : {}),
				createdAt: new Date(createdMs).toISOString(),
			};
			cards[cardId] = card;
			cardList.push(card);
			if (isDueNow) dueCardIds.push(cardId);
		}
	}

	writeJson(path.join(reviewDir, "cards.json"), cards);
	writeJson(path.join(reviewDir, "meta.json"), {
		settings: { newPerDay: 20, retention: 0.9 },
		introduced: {
			[dayKey(new Date(nowMs - 2 * DAY_MS), tzOffset)]: 20,
			[dayKey(new Date(nowMs - DAY_MS), tzOffset)]: 18,
			[dayKey(now, tzOffset)]: 10,
		},
	});

	const logLines: string[] = [];
	const logSpanMs = nowMs - startMs - 3 * 3600_000;
	for (let index = 0; index < LOG_LINE_COUNT; index++) {
		const isTodayEntry = index >= LOG_LINE_COUNT - 20;
		const card = cardList[index % cardList.length]!;
		const reviewedMs = isTodayEntry
			? nowMs - (LOG_LINE_COUNT - index) * 120_000
			: startMs + Math.floor((logSpanMs * index) / (LOG_LINE_COUNT - 20));
		const isLeechMiss = index % cardList.length < 80 && index % 5 === 0;
		const isWrong = isLeechMiss || index % 11 === 0;
		const isAccents = !isWrong && index % 13 === 0;
		const verdict: ReviewLogEntry["verdict"] = isWrong ? "wrong" : isAccents ? "accents" : "exact";
		const rating: ReviewLogEntry["rating"] = isWrong ? 1 : isAccents ? 2 : index % 4 === 0 ? 4 : 3;
		const logEntry: ReviewLogEntry = {
			cardId: card.id,
			rating,
			given: isWrong ? "x" : card.answer,
			verdict,
			elapsedDays: 1 + (index % 30),
			reviewedAt: new Date(reviewedMs).toISOString(),
			ms: 2400 + (index % 3500),
			...(index === 5000 || index === 25000 ? { knownRemoved: { slug: card.slug, lemma: card.lemma } } : {}),
		};
		logLines.push(JSON.stringify(logEntry));
	}
	fs.writeFileSync(path.join(reviewDir, "log.jsonl"), `${logLines.join("\n")}\n`, "utf-8");

	const knownUpdatedAt = new Date(nowMs - 30 * DAY_MS).toISOString();
	const knownWordsMap: Record<string, { lemma: string; at: string }> = {};
	for (let index = 0; index < KNOWN_WORD_COUNT; index++) {
		const entry = lexiconWords[index];
		if (entry) {
			knownWordsMap[entry.slug] = {
				lemma: entryLemma(entry),
				at: new Date(startMs + ((nowMs - startMs - 30 * DAY_MS) * index) / KNOWN_WORD_COUNT).toISOString(),
			};
		} else {
			const syntheticSlug = `bench-known-${String(index).padStart(5, "0")}`;
			knownWordsMap[syntheticSlug] = {
				lemma: `slovo${index}`,
				at: knownUpdatedAt,
			};
		}
	}
	writeJson(path.join(profileDir, "known.json"), { updatedAt: knownUpdatedAt, words: knownWordsMap });

	for (let index = 0; index < CHAT_COUNT; index++) {
		const createdMs = startMs + Math.floor(((nowMs - startMs) * index) / CHAT_COUNT);
		const updatedMs = createdMs + 900_000;
		const chatId = `chat_bench_${String(index).padStart(3, "0")}`;
		const messages = Array.from({ length: 14 }, (_, messageIndex) =>
			messageIndex % 2 === 0
				? {
						role: "user" as const,
						content: `Otázka ${messageIndex + 1} v rozhovore ${index + 1}: ako správne skloňovať slovo kniha v lokáli?`,
						timestamp: createdMs + messageIndex * 45_000,
					}
				: {
						role: "assistant" as const,
						content: [
							{
								type: "text" as const,
								text: `V lokáli jednotného čísla je tvar „o knihe“. V množnom čísle použijeme tvar „o knihách“. Príklad: Rozprávame sa o zaujímavej knihe (${index + 1}/${messageIndex + 1}).`,
							},
						],
						api: "openai-responses" as const,
						provider: "openrouter",
						model: "openai/gpt-4.1-mini",
						usage: {
							input: 420,
							output: 140,
							cacheRead: 0,
							cacheWrite: 0,
							totalTokens: 560,
							cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
						},
						stopReason: "stop" as const,
						timestamp: createdMs + messageIndex * 45_000 + 2000,
					},
		);
		const record: ChatRecord = {
			id: chatId,
			title: `Slovak grammar session #${index + 1}`,
			createdAt: new Date(createdMs).toISOString(),
			updatedAt: new Date(updatedMs).toISOString(),
			kind: index % 4 === 0 ? "practice" : "chat",
			messages: messages as unknown as ChatRecord["messages"],
			turns: Array.from({ length: 7 }, (_, turnIndex) => ({
				id: `turn_${index}_${turnIndex}`,
				messageId: `msg_${index}_${turnIndex}`,
				model: "openrouter:openai/gpt-4.1-mini",
				at: new Date(createdMs + turnIndex * 90_000).toISOString(),
				steps: [
					{
						inputTokens: 420,
						outputTokens: 140,
						cacheReadTokens: 0,
						cacheWriteTokens: 0,
						reasoningTokens: 0,
					},
				],
			})),
			version: CURRENT_CHAT_VERSION,
		};
		writeJson(path.join(chatsDir, `${chatId}.json`), record);
	}

	const storyIndexLines: string[] = [];
	const readLogLines: string[] = [];
	const sampleWords = lexiconWords.slice(0, 60);
	for (let index = 0; index < STORY_COUNT; index++) {
		const storyId = `bench-story-${String(index).padStart(2, "0")}`;
		const createdMs = startMs + Math.floor(((nowMs - startMs) * index) / STORY_COUNT);
		const wordA = sampleWords[index % sampleWords.length]!;
		const wordB = sampleWords[(index + 7) % sampleWords.length]!;
		const story: StoryRecord = {
			id: storyId,
			lang: "sk",
			series: "robo",
			episode: index + 1,
			genre: index % 2 === 0 ? "robo" : "dialogue",
			title: `Príbeh ${index + 1}: Ráno v Bratislave`,
			recap: `Martin a Zuzana sa stretli v kaviarni v epizóde ${index + 1}.`,
			level: index < 15 ? "A1" : index < 30 ? "A2" : "B1",
			chapter: "bench",
			theme: "daily life",
			createdAt: new Date(createdMs).toISOString(),
			sentences: Array.from({ length: 8 }, (_, sentenceIndex) => ({
				sk: `Dnes ráno ideme do mesta a kupujeme ${entryLemma(wordA)} v epizóde ${index + 1}, veta ${sentenceIndex + 1}.`,
				en: `This morning we go to town and buy ${wordA.en} in episode ${index + 1}, sentence ${sentenceIndex + 1}.`,
				tokens: [
					{ text: "Dnes", word: true, slug: "dnes", lemma: "dnes", gloss: "today" },
					{ text: " ", word: false },
					{ text: "ráno", word: true, slug: "rano", lemma: "ráno", gloss: "morning" },
					{ text: " ", word: false },
					{ text: entryLemma(wordA), word: true, slug: wordA.slug, lemma: entryLemma(wordA), gloss: wordA.en },
					{ text: ".", word: false },
				],
			})),
			newWords: [
				{ lemma: entryLemma(wordA), gloss: wordA.en, slug: wordA.slug },
				{ lemma: entryLemma(wordB), gloss: wordB.en, slug: wordB.slug },
			],
			questions: [
				{
					q: "Kde sa stretli?",
					options: ["V kaviarni", "Na stanici", "V parku"],
					answer: 0,
					kind: "recall",
				},
			],
			coverage: 0.96,
			wordCount: 96,
			drafts: 1,
			usage: { model: "bench:seed", steps: [] },
		};
		writeJson(path.join(storiesDir, `${storyId}.json`), story);
		const indexEntry: StoryIndexEntry = {
			id: story.id,
			series: story.series,
			episode: story.episode,
			title: story.title,
			level: story.level,
			theme: story.theme,
			genre: story.genre,
			createdAt: story.createdAt,
			wordCount: story.wordCount,
			coverage: story.coverage,
			newWords: story.newWords.map((word) => word.lemma),
			model: story.usage.model,
		};
		storyIndexLines.push(JSON.stringify(indexEntry));
		if (index < STORY_COUNT - 10) {
			const readEntry: ReadLogEntry = {
				storyId,
				at: new Date(createdMs + 3600_000).toISOString(),
				day: dayKey(new Date(createdMs + 3600_000), tzOffset),
				ms: 240_000,
				correct: 1,
				total: 1,
				answers: [0],
				tapped: [wordA.slug],
				queued: [],
				xp: 35,
			};
			readLogLines.push(JSON.stringify(readEntry));
		}
	}
	fs.writeFileSync(path.join(storiesDir, "index.jsonl"), `${storyIndexLines.join("\n")}\n`, "utf-8");
	fs.writeFileSync(path.join(storiesDir, "reads.jsonl"), `${readLogLines.join("\n")}\n`, "utf-8");

	const videoIndexLines: string[] = [];
	const watchLogLines: string[] = [];
	const measuredAt = new Date(nowMs - DAY_MS).toISOString();
	for (let index = 0; index < VIDEO_COUNT; index++) {
		const videoId = `skBnch${String(index).padStart(5, "0")}`;
		const createdMs = startMs + Math.floor(((nowMs - startMs) * index) / VIDEO_COUNT);
		const channelId = `UCbenchChannel${String(index % 10).padStart(8, "0")}`;
		const video: VideoRecord = {
			id: videoId,
			lang: "sk",
			url: `https://www.youtube.com/watch?v=${videoId}`,
			title: `Slovenský vlog #${index + 1} — každodenná reč`,
			channel: `Slovak Channel ${(index % 10) + 1}`,
			channelId,
			durationSec: 240 + (index % 6) * 30,
			source: { kind: "captions", trackLang: "sk", via: "test" },
			level: index < 20 ? "A2" : "B1",
			createdAt: new Date(createdMs).toISOString(),
			segments: Array.from({ length: 12 }, (_, segmentIndex) => ({
				i: segmentIndex,
				start: segmentIndex * 18,
				end: (segmentIndex + 1) * 18,
				sk: `Ahoj všetci, dnes ideme na výlet do Tatier a hovoríme po slovensky (${segmentIndex + 1}).`,
				en: `Hi everyone, today we are going on a trip to the Tatras and speaking Slovak (${segmentIndex + 1}).`,
				tokens: [
					{ text: "Ahoj", word: true, slug: "ahoj", lemma: "ahoj", gloss: "hello" },
					{ text: " ", word: false },
					{ text: "všetci", word: true, slug: "vsetci", lemma: "všetci", gloss: "everyone" },
				],
			})),
			questions: [
				{
					q: "Kam idú na výlet?",
					options: ["Do Tatier", "Do Košíc", "K moru"],
					answer: 0,
					kind: "recall",
				},
			],
			preTeach: [{ lemma: "výlet", gloss: "trip", slug: "vylet", count: 3, at: 0, example: "Ideme na výlet." }],
			coverage: 0.94,
			expected: 0.95,
			measure: MEASURE_VERSION,
			measuredAt,
			wordCount: 140,
			unknownCount: 4,
			usage: { model: "bench:seed", steps: [] },
			translatedBy: "model",
		};
		writeJson(path.join(mediaDir, `${videoId}.json`), video);
		const indexEntry: VideoIndexEntry = {
			id: video.id,
			title: video.title,
			channel: video.channel,
			channelId: video.channelId,
			durationSec: video.durationSec,
			level: video.level,
			createdAt: video.createdAt,
			coverage: video.coverage,
			measure: video.measure,
			wordCount: video.wordCount,
			segments: video.segments.length,
			preTeach: video.preTeach.map((word) => word.lemma),
			source: video.source.kind,
			model: video.usage.model,
			lang: video.lang,
			trackLang: video.source.trackLang,
		};
		videoIndexLines.push(JSON.stringify(indexEntry));
		if (index < VIDEO_COUNT - 5) {
			const watchEntry: WatchLogEntry = {
				videoId,
				at: new Date(createdMs + 7200_000).toISOString(),
				day: dayKey(new Date(createdMs + 7200_000), tzOffset),
				ms: 260_000,
				activeMs: 240_000,
				minutes: 4,
				mode: "step",
				segments: 12,
				gotFirst: 9,
				gotAfter: 2,
				missed: 1,
				replays: 3,
				slowed: 1,
				correct: 1,
				total: 1,
				answers: [0],
				tapped: [],
				queued: [],
				xp: 45,
				stats: Array.from({ length: 12 }, (_, segmentIndex) => ({
					i: segmentIndex,
					words: 11,
					sec: 5,
					replays: segmentIndex < 9 ? 0 : 1,
					slow: false,
					revealed: segmentIndex === 11,
					got: segmentIndex < 9 ? "first" : segmentIndex < 11 ? "after" : "no",
				})),
			};
			watchLogLines.push(JSON.stringify(watchEntry));
		}
	}
	fs.writeFileSync(path.join(mediaDir, "index.jsonl"), `${videoIndexLines.join("\n")}\n`, "utf-8");
	fs.writeFileSync(path.join(mediaDir, "watches.jsonl"), `${watchLogLines.join("\n")}\n`, "utf-8");
	writeJson(path.join(discoverDir, "creators.json"), {
		creators: [],
		keepReady: false,
		refreshedAt: now.toISOString(),
	});
	writeJson(path.join(discoverDir, "scans.json"), {});

	const units = allUnits();
	const unitProgress: ProgressRecord["units"] = {};
	for (let index = 0; index < units.length; index++) {
		const unit = units[index]!;
		const completed = index < Math.floor(units.length * 0.65);
		unitProgress[unit.id] = {
			lessons: completed ? 6 : index < units.length * 0.8 ? 2 : 0,
			reps: completed ? 72 : index < units.length * 0.8 ? 24 : 0,
			correct: completed ? 64 : index < units.length * 0.8 ? 19 : 0,
			lastAt: new Date(nowMs - (index % 20) * DAY_MS).toISOString(),
		};
	}

	const days: Record<string, DayRecord> = {};
	let totalXp = 0;
	for (let offset = THREE_YEARS_DAYS - 1; offset >= 0; offset--) {
		if (offset % 7 === 6 && offset > 14) continue;
		const key = dayKey(new Date(nowMs - offset * DAY_MS), tzOffset);
		const xp = 95 + (offset % 60);
		totalXp += xp;
		days[key] = {
			xp,
			lessons: offset % 2 === 0 ? 2 : 1,
			reps: offset % 2 === 0 ? 24 : 12,
			reviews: 50 + (offset % 25),
			reads: offset % 4 === 0 ? 1 : 0,
			listens: offset % 3 === 0 ? 1 : 0,
			watches: offset % 5 === 0 ? 1 : 0,
			speaks: offset % 6 === 0 ? 1 : 0,
			perfect: offset % 5 === 0 ? 1 : 0,
			minutes: 28 + (offset % 15),
			minutesBy: {
				lesson: 10,
				review: 8,
				listen: 5,
				read: 5 + (offset % 10),
			},
			hoursDone: round1(10 + ((THREE_YEARS_DAYS - offset) / THREE_YEARS_DAYS) * 180),
			unitsDone: Math.floor(((THREE_YEARS_DAYS - offset) / THREE_YEARS_DAYS) * 35),
			words: Math.floor(((THREE_YEARS_DAYS - offset) / THREE_YEARS_DAYS) * CARD_COUNT),
		};
	}

	const progress: ProgressRecord = {
		xp: totalXp,
		days,
		units: unitProgress,
		exams: {},
		recent: cardList.slice(0, 120).map((card) => card.id),
		bestBlitz: 18,
		goal: {
			level: "B2",
			minutesPerDay: 30,
			daysPerWeek: 5,
			onboardedAt: new Date(startMs).toISOString(),
		},
	};
	writeJson(path.join(profileDir, "progress.json"), progress);

	const grammarUnits = units.filter((unit) => unit.kind !== "words" && unit.kind !== "pairs").slice(0, 8);
	for (let dayIndex = 0; dayIndex < LESSON_LOG_DAYS; dayIndex++) {
		const dayMs = startMs + Math.floor(((nowMs - startMs) * dayIndex) / LESSON_LOG_DAYS);
		const key = dayKey(new Date(dayMs), tzOffset);
		const unit = grammarUnits[dayIndex % grammarUnits.length]!;
		const sampleCard = cardList[dayIndex % cardList.length]!;
		const lessonEntry: LessonLogEntry = {
			id: `lesson_bench_${dayIndex}`,
			at: new Date(dayMs).toISOString(),
			day: key,
			unit: unit.id,
			mode: "lesson",
			ms: 180_000,
			xp: 80,
			correct: 10,
			total: 12,
			perfect: false,
			queued: [sampleCard.slug],
			reps: Array.from({ length: 12 }, (_, repIndex) => ({
				itemId: `${sampleCard.slug}#${repIndex}`,
				kind: repIndex % 2 === 0 ? "type" : "choose",
				unit: unit.id,
				slug: sampleCard.slug,
				lemma: sampleCard.lemma,
				gloss: sampleCard.gloss,
				sentence: sampleCard.sentence,
				translation: sampleCard.translation,
				answer: sampleCard.answer,
				given: repIndex < 10 ? sampleCard.answer : "chyba",
				verdict: repIndex < 10 ? "exact" : "wrong",
				assisted: false,
			})),
		};
		const listenEntry: LessonLogEntry = {
			id: `listen_bench_${dayIndex}`,
			at: new Date(dayMs + 600_000).toISOString(),
			day: key,
			unit: "listen",
			mode: "listen",
			ms: 120_000,
			xp: 45,
			correct: 5,
			total: 6,
			perfect: false,
			queued: [],
			reps: Array.from({ length: 6 }, (_, repIndex) => ({
				itemId: `listen_${dayIndex}_${repIndex}`,
				kind: "listen",
				unit: "listen",
				slug: sampleCard.slug,
				lemma: sampleCard.lemma,
				gloss: sampleCard.gloss,
				sentence: sampleCard.sentence,
				translation: sampleCard.translation,
				answer: sampleCard.translation,
				given: repIndex < 5 ? sampleCard.translation : "other",
				verdict: repIndex < 5 ? "exact" : "wrong",
				assisted: false,
				ms: 3400 + repIndex * 180,
				heardMs: 2800,
				replays: repIndex === 5 ? 1 : 0,
				words: 7,
			})),
		};
		fs.writeFileSync(
			path.join(lessonsDir, `${key}.jsonl`),
			`${JSON.stringify(lessonEntry)}\n${JSON.stringify(listenEntry)}\n`,
			"utf-8",
		);
	}

	writeJson(
		path.join(savedDir, "favorites.json"),
		cardList.slice(0, 120).map((card) => card.slug),
	);
	writeJson(
		path.join(savedDir, "phrases.json"),
		Array.from({ length: 60 }, (_, index) => ({
			id: `sp_bench_${index}`,
			text: `Uložená veta číslo ${index + 1} v slovenčine.`,
			translation: `Saved sentence number ${index + 1} in Slovak.`,
			source: "lesson",
			savedAt: new Date(startMs + index * DAY_MS).toISOString(),
		})),
	);

	return {
		dataDir,
		authFile,
		cards: cardList.length,
		logLines: LOG_LINE_COUNT,
		chats: CHAT_COUNT,
		stories: STORY_COUNT,
		videos: VIDEO_COUNT,
		knownWords: KNOWN_WORD_COUNT,
		dueCardIds,
		seedMs: round1(performance.now() - seedStart),
	};
}

function resolveRuntime(useNode: boolean): { command: string; env: Record<string, string>; label: string } {
	if (useNode) {
		return { command: process.execPath, env: {}, label: "node" };
	}
	const electronBinary = require("electron") as string;
	return { command: electronBinary, env: { ELECTRON_RUN_AS_NODE: "1" }, label: "electron" };
}

async function spawnStandalone(
	runtime: { command: string; env: Record<string, string> },
	dataDir: string,
	authFile: string,
) {
	const port = await freePort();
	const baseUrl = `http://127.0.0.1:${port}`;
	const child = spawn(runtime.command, [SERVER_PATH], {
		cwd: STANDALONE,
		env: {
			...process.env,
			...runtime.env,
			NODE_ENV: "production",
			NEXT_TELEMETRY_DISABLED: "1",
			PORT: String(port),
			HOSTNAME: "127.0.0.1",
			LANNA_DATA_DIR: dataDir,
			LANNA_AUTH_FILE: authFile,
			LANNA_IGNORE_ENV_KEYS: "1",
		},
		stdio: ["ignore", "pipe", "pipe"],
	});
	const stderrTail: string[] = [];
	child.stderr.on("data", (chunk: Buffer) => {
		for (const line of chunk.toString("utf-8").split(/\r?\n/)) {
			if (line.trim()) stderrTail.push(line);
		}
		while (stderrTail.length > 30) stderrTail.shift();
	});

	const stop = async () => {
		if (child.exitCode !== null || child.killed) return;
		await new Promise<void>((resolve) => {
			child.once("exit", () => resolve());
			child.kill("SIGTERM");
			setTimeout(() => {
				if (child.exitCode === null) {
					try {
						child.kill("SIGKILL");
					} catch {
						// Process already exited.
					}
				}
				resolve();
			}, 3000);
		});
	};

	return { child, port, baseUrl, stderrTail, stop };
}

async function measureColdBoot(
	runtime: { command: string; env: Record<string, string> },
	dataDir: string,
	authFile: string,
): Promise<number> {
	const waitUntilUp = loadElectronWaitUntilUp();
	const server = await spawnStandalone(runtime, dataDir, authFile);
	const start = performance.now();
	try {
		if (waitUntilUp) {
			const ready = await waitUntilUp(server.baseUrl, { child: server.child });
			if (!ready) throw new Error("waitUntilUp returned false");
		} else {
			const ready = await fallbackWaitUntilUp(server.baseUrl);
			if (!ready) throw new Error("fallbackWaitUntilUp returned false");
		}
		return performance.now() - start;
	} catch (error) {
		throw new Error(
			`Cold boot failed: ${error instanceof Error ? error.message : String(error)}\n${server.stderrTail.join("\n")}`,
		);
	} finally {
		await server.stop();
	}
}

function formatTable(rows: ReadonlyArray<readonly string[]>, headers: readonly string[]): string {
	const widths = headers.map((header, column) =>
		Math.max(header.length, ...rows.map((row) => (row[column] ?? "").length)),
	);
	const formatRow = (row: readonly string[]) =>
		row
			.map((cell, column) => (column === 0 ? cell.padEnd(widths[column]!) : cell.padStart(widths[column]!)))
			.join("  ");
	return [formatRow(headers), widths.map((width) => "-".repeat(width)).join("  "), ...rows.map(formatRow)].join("\n");
}

async function main(): Promise<void> {
	const options = parseArgs(process.argv.slice(2));
	if (!fs.existsSync(SERVER_PATH)) {
		throw new Error(`Missing ${SERVER_PATH}. Run \`bun run build && node scripts/build-server.mjs\` first.`);
	}

	const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "lanna-heavy-bench-"));
	try {
		const seeded = seedHeavyProfile(tempDir);
		console.log(
			`Seeded 3-year profile in ${seeded.seedMs} ms (${seeded.cards} cards, ${seeded.logLines} log lines, ${seeded.chats} chats, ${seeded.stories} stories, ${seeded.videos} videos, ${seeded.knownWords} known words)`,
		);

		if (options.verifyData) {
			const verify = spawnSync(process.execPath, [path.join(ROOT, "scripts", "verify-data.mjs"), seeded.dataDir], {
				cwd: ROOT,
				encoding: "utf-8",
			});
			console.log(verify.stdout.trim());
			if (verify.status !== 0 || !verify.stdout.includes("0 with problems")) {
				throw new Error(`verify-data.mjs failed:\n${verify.stdout}\n${verify.stderr}`);
			}
		}

		const runtime = resolveRuntime(options.useNode);
		console.log(`Runtime: ${runtime.label} (${options.bootRuns} cold boots, ${options.runs} warm runs/route)`);

		const coldBootSamples: number[] = [];
		for (let runIndex = 0; runIndex < options.bootRuns; runIndex++) {
			const bootMs = await measureColdBoot(runtime, seeded.dataDir, seeded.authFile);
			coldBootSamples.push(bootMs);
		}
		const coldBootStats = summarize(coldBootSamples);

		const server = await spawnStandalone(runtime, seeded.dataDir, seeded.authFile);
		const routeLatencies: Record<string, StatSummary> = {};
		let memoryAfterWarmup: ProcessMemoryMb = { rssMb: 0, peakRssMb: 0 };
		let memoryAfterBench: ProcessMemoryMb = { rssMb: 0, peakRssMb: 0 };

		try {
			const waitUntilUp = loadElectronWaitUntilUp();
			if (waitUntilUp) await waitUntilUp(server.baseUrl, { child: server.child });
			else await fallbackWaitUntilUp(server.baseUrl);

			const getRoutes = [
				"/",
				"/review",
				"/progress",
				"/milestones",
				"/mistakes",
				"/words",
				"/read",
				"/watch",
				"/api/lesson?unit=words",
				"/api/review",
				"/api/chats",
			];

			for (const route of getRoutes) {
				const warmupResponse = await httpRequest(server.baseUrl, route);
				if (warmupResponse.status !== 200) {
					throw new Error(`Warmup GET ${route} returned ${warmupResponse.status}`);
				}
			}
			const warmupReviewPost = await httpRequest(server.baseUrl, "/api/review", {
				method: "POST",
				body: { cardId: seeded.dueCardIds[0], given: "test", ms: 2500, rating: 3, tz: 0 },
			});
			if (warmupReviewPost.status !== 200) {
				throw new Error(`Warmup POST /api/review returned ${warmupReviewPost.status}: ${warmupReviewPost.body}`);
			}

			memoryAfterWarmup = readProcessMemoryMb(server.child.pid!);

			for (const route of getRoutes) {
				const samples: number[] = [];
				for (let runIndex = 0; runIndex < options.runs; runIndex++) {
					const response = await httpRequest(server.baseUrl, route);
					if (response.status !== 200) {
						throw new Error(`GET ${route} returned ${response.status} on run ${runIndex + 1}`);
					}
					samples.push(response.durationMs);
				}
				routeLatencies[`GET ${route}`] = summarize(samples);
			}

			const postReviewSamples: number[] = [];
			for (let runIndex = 0; runIndex < options.runs; runIndex++) {
				const cardId = seeded.dueCardIds[runIndex + 1];
				const response = await httpRequest(server.baseUrl, "/api/review", {
					method: "POST",
					body: { cardId, given: "test", ms: 2500, rating: 3, tz: 0 },
				});
				if (response.status !== 200) {
					throw new Error(`POST /api/review returned ${response.status}: ${response.body}`);
				}
				postReviewSamples.push(response.durationMs);
			}
			routeLatencies["POST /api/review"] = summarize(postReviewSamples);

			memoryAfterBench = readProcessMemoryMb(server.child.pid!);
		} finally {
			await server.stop();
		}

		const rows: string[][] = [
			["Cold boot -> GET / 200", `${coldBootStats.p50} ms`, `${coldBootStats.p95} ms`, `${coldBootStats.mean} ms`],
			...Object.entries(routeLatencies).map(([name, stats]) => [
				name,
				`${stats.p50} ms`,
				`${stats.p95} ms`,
				`${stats.mean} ms`,
			]),
		];

		console.log("");
		console.log(formatTable(rows, ["Metric", "p50", "p95", "mean"]));
		console.log("");
		console.log(
			`Memory (after warm-up): RSS ${memoryAfterWarmup.rssMb} MB, Peak RSS ${memoryAfterWarmup.peakRssMb} MB`,
		);
		console.log(`Memory (after bench):   RSS ${memoryAfterBench.rssMb} MB, Peak RSS ${memoryAfterBench.peakRssMb} MB`);

		if (options.jsonOut) {
			const result = {
				recordedAt: new Date().toISOString(),
				runtime: runtime.label,
				runs: options.runs,
				bootRuns: options.bootRuns,
				seeded: {
					cards: seeded.cards,
					logLines: seeded.logLines,
					chats: seeded.chats,
					stories: seeded.stories,
					videos: seeded.videos,
					knownWords: seeded.knownWords,
				},
				coldBoot: coldBootStats,
				routes: routeLatencies,
				memoryAfterWarmup,
				memoryAfterBench,
			};
			fs.mkdirSync(path.dirname(path.resolve(options.jsonOut)), { recursive: true });
			fs.writeFileSync(options.jsonOut, `${JSON.stringify(result, null, 2)}\n`, "utf-8");
			console.log(`Wrote JSON results to ${options.jsonOut}`);
		}
	} finally {
		if (!options.keepData) {
			fs.rmSync(tempDir, { recursive: true, force: true });
		} else {
			console.log(`Kept scratch data at ${tempDir}`);
		}
	}
}

main().catch((error) => {
	console.error(error instanceof Error ? (error.stack ?? error.message) : String(error));
	process.exit(1);
});
