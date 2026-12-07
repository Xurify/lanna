import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import puppeteer from "puppeteer-core";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);

function parseArgs(argv) {
	let jsonOut = "";
	let chrome = process.env.CHROME_PATH ?? "";
	let keepDir = false;
	let portOverride = 0;
	for (let index = 0; index < argv.length; index += 1) {
		const arg = argv[index];
		if (arg === "--json") jsonOut = argv[++index] ?? "";
		else if (arg === "--chrome") chrome = argv[++index] ?? "";
		else if (arg === "--keep-dir") keepDir = true;
		else if (arg === "--port") portOverride = Number(argv[++index] ?? 0);
	}
	return { jsonOut, chrome, keepDir, portOverride };
}

function findChrome(override) {
	const candidates = [
		override,
		"C:/Program Files/Google/Chrome/Application/chrome.exe",
		"C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
		"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
		"/usr/bin/google-chrome",
	].filter(Boolean);
	return candidates.find((candidate) => fs.existsSync(candidate));
}

function freePort() {
	return new Promise((resolve, reject) => {
		const server = net.createServer();
		server.once("error", reject);
		server.listen(0, "127.0.0.1", () => {
			const address = server.address();
			server.close(() => resolve(typeof address === "object" && address ? address.port : 0));
		});
	});
}

function round1(value) {
	return Math.round(value * 10) / 10;
}

function summarize(values) {
	if (values.length === 0) {
		return { count: 0, p50: 0, p95: 0, mean: 0, min: 0, max: 0, samples: [] };
	}
	const sorted = [...values].sort((left, right) => left - right);
	const percentile = (fraction) => {
		const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * fraction) - 1));
		return sorted[index];
	};
	const total = sorted.reduce((accumulator, value) => accumulator + value, 0);
	return {
		count: sorted.length,
		p50: round1(percentile(0.5)),
		p95: round1(percentile(0.95)),
		mean: round1(total / sorted.length),
		min: round1(sorted[0]),
		max: round1(sorted[sorted.length - 1]),
		samples: values.map(round1),
	};
}

function audioKey(lang, voice, text) {
	const trimmed = text.normalize("NFC").trim();
	return crypto.createHash("sha256").update(`${lang}\u0000${voice}\u0000${trimmed}`).digest("hex");
}

function makeWavClip(durationMs = 90, frequencyHz = 440, sampleRate = 22050) {
	const sampleCount = Math.max(1, Math.round((sampleRate * durationMs) / 1000));
	const dataSize = sampleCount * 2;
	const buffer = Buffer.alloc(44 + dataSize);
	buffer.write("RIFF", 0);
	buffer.writeUInt32LE(36 + dataSize, 4);
	buffer.write("WAVE", 8);
	buffer.write("fmt ", 12);
	buffer.writeUInt32LE(16, 16);
	buffer.writeUInt16LE(1, 20);
	buffer.writeUInt16LE(1, 22);
	buffer.writeUInt32LE(sampleRate, 24);
	buffer.writeUInt32LE(sampleRate * 2, 28);
	buffer.writeUInt16LE(2, 32);
	buffer.writeUInt16LE(16, 34);
	buffer.write("data", 36);
	buffer.writeUInt32LE(dataSize, 40);
	for (let sampleIndex = 0; sampleIndex < sampleCount; sampleIndex += 1) {
		const envelope = Math.min(1, sampleIndex / 100, (sampleCount - sampleIndex) / 100);
		const value = Math.sin((2 * Math.PI * frequencyHz * sampleIndex) / sampleRate) * 0.25 * envelope;
		buffer.writeInt16LE(Math.round(value * 32767), 44 + sampleIndex * 2);
	}
	return buffer;
}

// MPEG-1 Layer III 128 kbps 44100 Hz mono silent frames (417 bytes, ~26.12 ms per frame).
function makeMp3Clip(frameCount = 4) {
	const frameSize = 417;
	const buffer = Buffer.alloc(frameSize * frameCount);
	for (let frameIndex = 0; frameIndex < frameCount; frameIndex += 1) {
		const offset = frameIndex * frameSize;
		buffer[offset] = 0xff;
		buffer[offset + 1] = 0xfb;
		buffer[offset + 2] = 0x90;
		buffer[offset + 3] = 0xc4;
	}
	return buffer;
}

function tokenizeSentence(sentence) {
	return sentence
		.split(/(\p{L}+|\s+)/u)
		.filter((part) => part !== "")
		.map((part) => ({
			text: part,
			word: /\p{L}/u.test(part),
		}));
}

function seedBenchmarkSandbox(dataDir) {
	const authFile = path.join(dataDir, "auth.json");
	fs.writeFileSync(authFile, "{}\n", "utf-8");
	const seedEnv = {
		...process.env,
		LANNA_DATA_DIR: dataDir,
		LANNA_AUTH_FILE: authFile,
		LANNA_PROFILE: "slovak",
		ELEVENLABS_API_KEY: "",
		PIPER_PATH: "",
	};
	for (const scriptName of ["demo-measured-minutes.ts", "seed-stories.ts"]) {
		const result = spawnSync("bun", [path.join(ROOT, "scripts", scriptName)], {
			cwd: ROOT,
			env: seedEnv,
			stdio: "pipe",
			encoding: "utf-8",
			shell: process.platform === "win32",
		});
		if (result.status !== 0) {
			throw new Error(`${scriptName} failed:\n${result.stderr || result.stdout}`);
		}
	}

	const lexiconPath = path.join(ROOT, "curriculum", "slovak", "lexicon.json");
	const lexiconRaw = JSON.parse(fs.readFileSync(lexiconPath, "utf-8"));
	const entries = Array.isArray(lexiconRaw) ? lexiconRaw : (lexiconRaw.words ?? lexiconRaw.entries ?? []);

	const reviewCards = {};
	const reviewAnswersBySentence = {};
	const dueTime = new Date(Date.now() - 3_600_000).toISOString();
	let cardCount = 0;
	for (const entry of entries) {
		if (cardCount >= 18) break;
		const examples = Array.isArray(entry.examples) ? entry.examples : [];
		for (let exampleIndex = 0; exampleIndex < examples.length; exampleIndex += 1) {
			const example = examples[exampleIndex];
			if (!example?.cloze || example.rejected) continue;
			const sentence =
				typeof example.text === "string" ? example.text : typeof example.sk === "string" ? example.sk : "";
			const answer = typeof example.cloze.answer === "string" ? example.cloze.answer : "";
			const at = typeof example.cloze.at === "number" ? example.cloze.at : -1;
			if (!sentence || !answer || at < 0 || /\s/.test(answer)) continue;
			if (sentence.slice(at, at + answer.length) !== answer) continue;
			const cardId = `${entry.slug}#${exampleIndex}`;
			reviewCards[cardId] = {
				id: cardId,
				slug: entry.slug,
				lemma: entry.lemma ?? entry.sk ?? answer,
				gloss: typeof entry.en === "string" ? entry.en : "",
				sentence,
				translation: typeof example.en === "string" ? example.en : "",
				answer,
				at,
				state: "review",
				due: new Date(Date.now() - (20 - cardCount) * 60_000).toISOString(),
				reps: 1,
				lapses: 0,
				createdAt: dueTime,
				lastReview: dueTime,
				memory: { stability: 1.5, difficulty: 5 },
			};
			reviewAnswersBySentence[sentence] = answer;
			cardCount += 1;
			break;
		}
	}

	const reviewDir = path.join(dataDir, "profiles", "slovak", "review");
	fs.mkdirSync(reviewDir, { recursive: true });
	fs.writeFileSync(path.join(reviewDir, "cards.json"), JSON.stringify(reviewCards, null, "\t"));

	const fiftySentences = Array.from({ length: 50 }, (_, index) => {
		const number = index + 1;
		return {
			sk: `Bench veta číslo ${number} pre zvukový test.`,
			en: `Bench sentence number ${number} for the audio test.`,
			tokens: tokenizeSentence(`Bench veta číslo ${number} pre zvukový test.`),
		};
	});
	const storiesDir = path.join(dataDir, "profiles", "slovak", "stories");
	fs.mkdirSync(storiesDir, { recursive: true });
	const benchStory = {
		id: "bench-50",
		lang: "sk",
		series: "robo",
		episode: 99,
		title: "Audio Leak Bench 50",
		level: "A2",
		chapter: "hello",
		theme: "bench",
		createdAt: new Date().toISOString(),
		sentences: fiftySentences,
		questions: [],
		newWords: [],
		recap: "",
		coverage: 1,
		wordCount: 350,
		usage: { model: "fixture:bench", steps: [] },
		drafts: 1,
	};
	fs.writeFileSync(path.join(storiesDir, "bench-50.json"), JSON.stringify(benchStory, null, "\t"));
	const storyIndexPath = path.join(storiesDir, "index.jsonl");
	const benchIndexEntry = {
		id: benchStory.id,
		series: benchStory.series,
		episode: benchStory.episode,
		title: benchStory.title,
		level: benchStory.level,
		theme: benchStory.theme,
		chapter: benchStory.chapter,
		createdAt: benchStory.createdAt,
		wordCount: benchStory.wordCount,
		coverage: benchStory.coverage,
		newWords: [],
		model: benchStory.usage.model,
	};
	fs.appendFileSync(storyIndexPath, `${JSON.stringify(benchIndexEntry)}\n`, "utf-8");

	const audioDir = path.join(dataDir, "audio");
	fs.mkdirSync(path.join(audioDir, "sk", "female"), { recursive: true });
	fs.mkdirSync(path.join(audioDir, "sk", "slovak-wiki"), { recursive: true });

	const standardWav = makeWavClip(95, 440);
	const fastWav = makeWavClip(45, 520);
	const standardMp3 = makeMp3Clip(4);
	const fastMp3 = makeMp3Clip(2);

	fs.writeFileSync(path.join(audioDir, "sk", "female", "bench-std.wav"), standardWav);
	fs.writeFileSync(path.join(audioDir, "sk", "female", "bench-fast.wav"), fastWav);
	fs.writeFileSync(path.join(audioDir, "sk", "slovak-wiki", "bench-std.mp3"), standardMp3);
	fs.writeFileSync(path.join(audioDir, "sk", "slovak-wiki", "bench-fast.mp3"), fastMp3);

	const indexedTexts = new Set();
	const lines = [];
	const nowIso = new Date().toISOString();
	const addClip = (text, fast = false) => {
		const trimmed = typeof text === "string" ? text.normalize("NFC").trim() : "";
		if (!trimmed) return;
		const tag = `${fast ? "fast" : "std"}:${trimmed}`;
		if (indexedTexts.has(tag)) return;
		indexedTexts.add(tag);
		const wavRel = fast ? "sk/female/bench-fast.wav" : "sk/female/bench-std.wav";
		const mp3Rel = fast ? "sk/slovak-wiki/bench-fast.mp3" : "sk/slovak-wiki/bench-std.mp3";
		const wavBytes = fast ? fastWav.length : standardWav.length;
		const mp3Bytes = fast ? fastMp3.length : standardMp3.length;
		lines.push(
			JSON.stringify({
				key: audioKey("sk", "female", trimmed),
				lang: "sk",
				voice: "female",
				tier: "piper",
				text: trimmed,
				file: wavRel,
				bytes: wavBytes,
				createdAt: nowIso,
			}),
		);
		lines.push(
			JSON.stringify({
				key: audioKey("sk", "slovak-wiki", trimmed),
				lang: "sk",
				voice: "slovak-wiki",
				tier: "slovak-wiki",
				text: trimmed,
				file: mp3Rel,
				bytes: mp3Bytes,
				createdAt: nowIso,
			}),
		);
	};

	for (const entry of entries) {
		const lemmaText = typeof entry.lemma === "string" ? entry.lemma : typeof entry.sk === "string" ? entry.sk : "";
		if (lemmaText) addClip(lemmaText, false);
		const examples = Array.isArray(entry.examples) ? entry.examples : [];
		for (const example of examples) {
			const sentenceText =
				typeof example.text === "string" ? example.text : typeof example.sk === "string" ? example.sk : "";
			if (sentenceText) addClip(sentenceText, false);
		}
	}
	for (const sentence of Object.keys(reviewAnswersBySentence)) {
		addClip(sentence, false);
	}
	for (const fileName of fs.readdirSync(storiesDir)) {
		if (!fileName.endsWith(".json") || fileName === "index.json") continue;
		const story = JSON.parse(fs.readFileSync(path.join(storiesDir, fileName), "utf-8"));
		if (!Array.isArray(story.sentences)) continue;
		const isFast = story.id === "bench-50";
		for (const sentence of story.sentences) {
			if (typeof sentence.sk === "string") addClip(sentence.sk, isFast);
		}
	}

	fs.writeFileSync(path.join(audioDir, "index.jsonl"), `${lines.join("\n")}\n`, "utf-8");

	return {
		authFile,
		reviewAnswersBySentence,
		sampleSentence: Object.keys(reviewAnswersBySentence)[0] ?? "Dobrý deň.",
	};
}

function killProcessTree(pid) {
	if (!pid) return;
	if (process.platform === "win32") {
		spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore" });
	} else {
		try {
			process.kill(pid, "SIGTERM");
		} catch {
			// Process already exited.
		}
	}
}

async function waitForServer(url, timeoutMs = 45_000) {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		try {
			const response = await fetch(url, { signal: AbortSignal.timeout(3000) });
			if (response.status < 500) return;
		} catch {
			// Server still starting.
		}
		await new Promise((resolve) => setTimeout(resolve, 250));
	}
	throw new Error(`Server at ${url} did not become ready within ${timeoutMs} ms`);
}

function installPageProbe() {
	const activeUrls = new Set();
	const allElements = [];
	const state = {
		actionAt: 0,
		lastEndedAt: 0,
		createdUrls: 0,
		revokedUrls: 0,
		peakActiveUrls: 0,
		createdElements: 0,
		peakLiveElements: 0,
		ttsFetches: 0,
		plays: [],
		endedCount: 0,
		browserFallbackCalls: 0,
	};

	const originalCreateObjectURL = URL.createObjectURL.bind(URL);
	const originalRevokeObjectURL = URL.revokeObjectURL.bind(URL);
	URL.createObjectURL = function patchedCreateObjectURL(object) {
		const url = originalCreateObjectURL(object);
		state.createdUrls += 1;
		activeUrls.add(url);
		if (activeUrls.size > state.peakActiveUrls) state.peakActiveUrls = activeUrls.size;
		return url;
	};
	URL.revokeObjectURL = function patchedRevokeObjectURL(url) {
		state.revokedUrls += 1;
		activeUrls.delete(url);
		return originalRevokeObjectURL(url);
	};

	const liveElementCount = () => {
		let count = 0;
		for (const element of allElements) {
			const src = element.getAttribute("src");
			if (src && src.length > 0) count += 1;
		}
		return count;
	};

	const OriginalAudio = window.Audio;
	function TrackedAudio(src) {
		const element = src !== undefined ? new OriginalAudio(src) : new OriginalAudio();
		state.createdElements += 1;
		allElements.push(element);
		element.addEventListener("ended", () => {
			state.endedCount += 1;
			state.lastEndedAt = performance.now();
		});
		const live = liveElementCount();
		if (live > state.peakLiveElements) state.peakLiveElements = live;
		return element;
	}
	TrackedAudio.prototype = OriginalAudio.prototype;
	window.Audio = TrackedAudio;

	const originalPlay = HTMLAudioElement.prototype.play;
	HTMLAudioElement.prototype.play = function patchedPlay() {
		const element = this;
		const playCalledAt = performance.now();
		const actionAtSnapshot = state.actionAt;
		const endedAtSnapshot = state.lastEndedAt;
		const live = liveElementCount();
		if (live > state.peakLiveElements) state.peakLiveElements = live;

		const recordPlaying = () => {
			const now = performance.now();
			state.plays.push({
				at: now,
				actionToPlayingMs: actionAtSnapshot > 0 ? Math.max(0, now - actionAtSnapshot) : null,
				playToPlayingMs: Math.max(0, now - playCalledAt),
				gapFromPreviousEndMs: endedAtSnapshot > 0 ? Math.max(0, now - endedAtSnapshot) : null,
				readyState: element.readyState,
			});
		};
		element.addEventListener("playing", recordPlaying, { once: true });
		return originalPlay.apply(element, arguments);
	};

	const originalFetch = window.fetch.bind(window);
	window.fetch = function patchedFetch(input, init) {
		const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
		if (url.includes("/api/tts")) state.ttsFetches += 1;
		return originalFetch(input, init);
	};

	window.__audioBench = {
		markAction() {
			state.actionAt = performance.now();
		},
		resetWindow() {
			state.plays.length = 0;
			state.endedCount = 0;
			state.lastEndedAt = 0;
			state.actionAt = 0;
			state.ttsFetches = 0;
		},
		snapshot() {
			return {
				createdUrls: state.createdUrls,
				revokedUrls: state.revokedUrls,
				liveUrls: activeUrls.size,
				peakActiveUrls: state.peakActiveUrls,
				createdElements: state.createdElements,
				liveElementsWithSrc: liveElementCount(),
				peakLiveElements: state.peakLiveElements,
				ttsFetches: state.ttsFetches,
				playCount: state.plays.length,
				endedCount: state.endedCount,
				plays: state.plays.slice(),
			};
		},
	};
}

async function waitForPlayCount(page, targetCount, timeoutMs = 8000) {
	await page.waitForFunction(
		(expected) => (window.__audioBench?.snapshot().playCount ?? 0) >= expected,
		{
			timeout: timeoutMs,
		},
		targetCount,
	);
}

async function benchLesson(browser, baseUrl) {
	const page = await browser.newPage();
	await page.evaluateOnNewDocument(installPageProbe);
	try {
		await page.goto(`${baseUrl}/lesson?unit=words&stage=practice`, { waitUntil: "domcontentloaded" });
		await page.waitForSelector('[data-testid="lesson-intro"], [data-testid="rep-single"], [data-testid="rep-split"]', {
			timeout: 15_000,
		});
		for (let step = 0; step < 10; step += 1) {
			const introStart = await page.$('[data-testid="intro-start"]');
			if (introStart) {
				await introStart.click();
				break;
			}
			const introNext = await page.$('[data-testid="intro-next"]');
			if (introNext) {
				await introNext.click();
				await new Promise((resolve) => setTimeout(resolve, 100));
				continue;
			}
			break;
		}
		await page.waitForSelector('[data-testid="rep-single"], [data-testid="rep-split"]', { timeout: 10_000 });
		await new Promise((resolve) => setTimeout(resolve, 400));

		const latencies = [];
		const playToPlaying = [];

		for (let repIndex = 0; repIndex < 12; repIndex += 1) {
			const beforeSnap = await page.evaluate(() => window.__audioBench.snapshot());
			const startPlayCount = beforeSnap.playCount;

			const dontKnow = await page.$('[data-testid="lesson-dont-know"]');
			const options = await page.$$('[data-testid="lesson-options"] button');
			const alreadyFeedback = await page.$('[data-testid="lesson-continue"]');

			if (!alreadyFeedback) {
				if (dontKnow) {
					await page.evaluate(() => window.__audioBench.markAction());
					await dontKnow.click();
				} else if (options.length > 0) {
					await page.evaluate(() => window.__audioBench.markAction());
					await options[0].click();
					await new Promise((resolve) => setTimeout(resolve, 60));
					const retryDontKnow = await page.$('[data-testid="lesson-dont-know"]');
					if (retryDontKnow) {
						await page.evaluate(() => window.__audioBench.markAction());
						await retryDontKnow.click();
					}
				}
			}

			await page.waitForSelector('[data-testid="lesson-continue"]', { timeout: 8000 });
			const gotPlay = await waitForPlayCount(page, startPlayCount + 1, 4000)
				.then(() => true)
				.catch(() => false);
			if (gotPlay) {
				const afterSnap = await page.evaluate(() => window.__audioBench.snapshot());
				const latest = afterSnap.plays[afterSnap.plays.length - 1];
				if (latest?.actionToPlayingMs !== null && latest?.actionToPlayingMs !== undefined) {
					latencies.push(latest.actionToPlayingMs);
					playToPlaying.push(latest.playToPlayingMs);
				}
			}

			await new Promise((resolve) => setTimeout(resolve, 250));
			const continueBtn = await page.$('[data-testid="lesson-continue"]');
			if (!continueBtn) break;
			await page.evaluate(() => window.__audioBench.markAction());
			await continueBtn.click();
			await page
				.waitForFunction(
					() =>
						!document.querySelector('[data-testid="lesson-continue"]') ||
						Boolean(document.querySelector('[data-testid="lesson-end-score"]')),
					{ timeout: 5000 },
				)
				.catch(() => {});
			const ended = await page.$('[data-testid="lesson-end-score"]');
			if (ended) break;
			await new Promise((resolve) => setTimeout(resolve, 250));
		}

		const finalSnap = await page.evaluate(() => window.__audioBench.snapshot());
		return {
			repsMeasured: latencies.length,
			actionToPlaying: summarize(latencies),
			playToPlaying: summarize(playToPlaying),
			ttsFetches: finalSnap.ttsFetches,
		};
	} finally {
		await page.close();
	}
}

async function benchReview(browser, baseUrl, reviewAnswersBySentence) {
	const page = await browser.newPage();
	await page.evaluateOnNewDocument(installPageProbe);
	try {
		await page.goto(`${baseUrl}/review`, { waitUntil: "domcontentloaded" });
		await page.waitForSelector('[data-testid="review-card"]', { timeout: 10_000 });
		await new Promise((resolve) => setTimeout(resolve, 350));

		const latencies = [];
		const rapidLatencies = [];
		const playToPlaying = [];

		for (let cardIndex = 0; cardIndex < 10; cardIndex += 1) {
			const sentence = await page.evaluate(
				() => document.querySelector('[data-testid="review-card"] form')?.getAttribute("data-ask-context") ?? "",
			);
			const answer = reviewAnswersBySentence[sentence] ?? "test";
			const startPlayCount = await page.evaluate(() => window.__audioBench.snapshot().playCount);

			const inputs = await page.$$('[data-testid="review-input"]');
			if (inputs.length === 1) {
				await inputs[0].click();
				await inputs[0].type(answer);
				await page.evaluate(() => window.__audioBench.markAction());
				await page.click('[data-testid="review-check"]');
			} else {
				await page.evaluate(() => window.__audioBench.markAction());
				await page.click('[data-testid="review-dont-know"]');
			}

			await waitForPlayCount(page, startPlayCount + 1, 5000);
			const afterSnap = await page.evaluate(() => window.__audioBench.snapshot());
			const latest = afterSnap.plays[afterSnap.plays.length - 1];
			if (latest?.actionToPlayingMs !== null && latest?.actionToPlayingMs !== undefined) {
				latencies.push(latest.actionToPlayingMs);
				playToPlaying.push(latest.playToPlayingMs);
				if (cardIndex >= 1) rapidLatencies.push(latest.actionToPlayingMs);
			}

			await page.waitForSelector('[data-testid="review-continue"]', { timeout: 5000 });
			await new Promise((resolve) => setTimeout(resolve, 100));
			await page.click('[data-testid="review-continue"]');
			await page.waitForFunction(
				(previousSentence) => {
					const current =
						document.querySelector('[data-testid="review-card"] form')?.getAttribute("data-ask-context") ?? "";
					return current !== "" && current !== previousSentence;
				},
				{ timeout: 6000 },
				sentence,
			);
			// Brief pause on card 0-4 (normal pace) and immediate advance on card 5-9 (tests upcoming prefetch).
			await new Promise((resolve) => setTimeout(resolve, cardIndex < 5 ? 200 : 15));
		}

		const finalSnap = await page.evaluate(() => window.__audioBench.snapshot());
		return {
			cardsMeasured: latencies.length,
			actionToPlaying: summarize(latencies),
			subsequentCards: summarize(rapidLatencies),
			playToPlaying: summarize(playToPlaying),
			ttsFetches: finalSnap.ttsFetches,
		};
	} finally {
		await page.close();
	}
}

async function benchListen(browser, baseUrl) {
	const page = await browser.newPage();
	await page.evaluateOnNewDocument(installPageProbe);
	try {
		await page.goto(`${baseUrl}/listen`, { waitUntil: "domcontentloaded" });
		await page.waitForSelector('[data-testid="listen-play"]', { timeout: 10_000 });
		await waitForPlayCount(page, 1, 6000);

		const advanceLatencies = [];
		const replayLatencies = [];

		for (let lineIndex = 0; lineIndex < 8; lineIndex += 1) {
			await new Promise((resolve) => setTimeout(resolve, 220));
			const beforeReplayCount = await page.evaluate(() => window.__audioBench.snapshot().playCount);
			await page.evaluate(() => window.__audioBench.markAction());
			await page.click('[data-testid="listen-play"]');
			await waitForPlayCount(page, beforeReplayCount + 1, 5000);
			const afterReplay = await page.evaluate(() => window.__audioBench.snapshot());
			const replayEntry = afterReplay.plays[afterReplay.plays.length - 1];
			if (replayEntry?.actionToPlayingMs !== null && replayEntry?.actionToPlayingMs !== undefined) {
				replayLatencies.push(replayEntry.actionToPlayingMs);
			}

			await page.click('[data-testid="listen-give-up"]');
			await page.waitForSelector('[data-testid="listen-continue"]', { timeout: 5000 });
			const beforeAdvanceCount = await page.evaluate(() => window.__audioBench.snapshot().playCount);
			await page.evaluate(() => window.__audioBench.markAction());
			await page.click('[data-testid="listen-continue"]');
			const gotNext = await waitForPlayCount(page, beforeAdvanceCount + 1, 5000)
				.then(() => true)
				.catch(() => false);
			if (!gotNext) break;
			const afterAdvance = await page.evaluate(() => window.__audioBench.snapshot());
			const advanceEntry = afterAdvance.plays[afterAdvance.plays.length - 1];
			if (advanceEntry?.actionToPlayingMs !== null && advanceEntry?.actionToPlayingMs !== undefined) {
				advanceLatencies.push(advanceEntry.actionToPlayingMs);
			}
		}

		const finalSnap = await page.evaluate(() => window.__audioBench.snapshot());
		return {
			advancesMeasured: advanceLatencies.length,
			advanceToPlaying: summarize(advanceLatencies),
			replayToPlaying: summarize(replayLatencies),
			ttsFetches: finalSnap.ttsFetches,
		};
	} finally {
		await page.close();
	}
}

async function benchRead(browser, baseUrl) {
	const page = await browser.newPage();
	await page.evaluateOnNewDocument(installPageProbe);
	try {
		await page.goto(`${baseUrl}/read?id=ep-001-martin-na-trhu`, { waitUntil: "domcontentloaded" });
		await page.waitForSelector('[data-testid="read-play-all"]', { timeout: 10_000 });
		const sentenceCount = await page.evaluate(() => document.querySelectorAll('[data-testid="read-sentence"]').length);
		await new Promise((resolve) => setTimeout(resolve, 350));

		await page.evaluate(() => window.__audioBench.markAction());
		await page.click('[data-testid="read-play-all"]');
		await waitForPlayCount(page, Math.min(sentenceCount, 8), 15_000);
		await new Promise((resolve) => setTimeout(resolve, 200));
		const snap = await page.evaluate(() => window.__audioBench.snapshot());
		const firstClickMs = snap.plays[0]?.actionToPlayingMs ?? 0;
		const interSentenceGaps = snap.plays
			.slice(1)
			.map((entry) => entry.gapFromPreviousEndMs)
			.filter((value) => typeof value === "number");
		return {
			sentencesPlayed: snap.plays.length,
			firstClickToPlayingMs: round1(firstClickMs),
			interSentenceGap: summarize(interSentenceGaps),
			ttsFetches: snap.ttsFetches,
		};
	} finally {
		await page.close();
	}
}

async function benchFiftyRepLeak(browser, baseUrl) {
	const page = await browser.newPage();
	await page.evaluateOnNewDocument(installPageProbe);
	try {
		await page.goto(`${baseUrl}/read?id=bench-50`, { waitUntil: "domcontentloaded" });
		await page.waitForSelector('[data-testid="read-play-all"]', { timeout: 10_000 });
		await new Promise((resolve) => setTimeout(resolve, 350));

		await page.evaluate(() => window.__audioBench.markAction());
		await page.click('[data-testid="read-play-all"]');
		await page.waitForFunction(() => (window.__audioBench?.snapshot().endedCount ?? 0) >= 50, { timeout: 25_000 });
		await new Promise((resolve) => setTimeout(resolve, 200));
		const snap = await page.evaluate(() => window.__audioBench.snapshot());
		const interSentenceGaps = snap.plays
			.slice(1)
			.map((entry) => entry.gapFromPreviousEndMs)
			.filter((value) => typeof value === "number");
		return {
			repsCompleted: snap.endedCount,
			interSentenceGap: summarize(interSentenceGaps),
			createdBlobUrls: snap.createdUrls,
			revokedBlobUrls: snap.revokedUrls,
			liveBlobUrlsAtEnd: snap.liveUrls,
			peakLiveBlobUrls: snap.peakActiveUrls,
			createdAudioElements: snap.createdElements,
			liveAudioElementsWithSrc: snap.liveElementsWithSrc,
			peakLiveAudioElements: snap.peakLiveElements,
			ttsFetches: snap.ttsFetches,
		};
	} finally {
		await page.close();
	}
}

async function benchOfflineFallback(browser, baseUrl, sampleSentence) {
	const warmDiskMs = [];
	let etag = "";
	for (let run = 0; run < 25; run += 1) {
		const start = performance.now();
		const response = await fetch(`${baseUrl}/api/tts?lang=sk&text=${encodeURIComponent(sampleSentence)}`, {
			signal: AbortSignal.timeout(5000),
		});
		await response.arrayBuffer();
		warmDiskMs.push(performance.now() - start);
		if (!etag) etag = response.headers.get("etag") ?? "";
	}

	const revalMs = [];
	let revalStatus = 0;
	for (let run = 0; run < 25; run += 1) {
		const start = performance.now();
		const response = await fetch(`${baseUrl}/api/tts?lang=sk&text=${encodeURIComponent(sampleSentence)}`, {
			headers: etag ? { "if-none-match": etag } : {},
			signal: AbortSignal.timeout(5000),
		});
		revalStatus = response.status;
		await response.arrayBuffer();
		revalMs.push(performance.now() - start);
	}

	const skipAllMs = [];
	let skipAllStatus = 0;
	for (let run = 0; run < 5; run += 1) {
		const start = performance.now();
		const response = await fetch(
			`${baseUrl}/api/tts?lang=sk&text=${encodeURIComponent(`Uncached fallback probe ${run}`)}&skip=elevenlabs,edge,piper`,
			{ signal: AbortSignal.timeout(5000) },
		);
		skipAllStatus = response.status;
		await response.arrayBuffer();
		skipAllMs.push(performance.now() - start);
	}

	const page = await browser.newPage();
	await page.evaluateOnNewDocument(() => {
		// Simulate a headless/desktop system with no speechSynthesis voice where speak() never fires onend.
		Object.defineProperty(window, "speechSynthesis", {
			configurable: true,
			value: {
				cancel() {},
				getVoices() {
					return [];
				},
				speak() {},
			},
		});
	});
	await page.setRequestInterception(true);
	let interceptMode = "pass";
	page.on("request", (request) => {
		if (request.url().includes("/api/tts") && interceptMode !== "pass") {
			if (interceptMode === "offline") {
				void request.abort("internetdisconnected");
				return;
			}
			if (interceptMode === "503") {
				void request.respond({ status: 503, contentType: "application/json", body: '{"message":"offline"}' });
				return;
			}
		}
		void request.continue();
	});

	let clientOfflineSettleMs = 0;
	let clientOfflineHung = false;
	let clientBrokenSettleMs = 0;
	let clientBrokenHung = false;
	try {
		await page.goto(`${baseUrl}/listen`, { waitUntil: "domcontentloaded" });
		await page.waitForSelector('[data-testid="listen-play"]', { timeout: 10_000 });
		await new Promise((resolve) => setTimeout(resolve, 150));

		interceptMode = "offline";
		const startOffline = performance.now();
		await page.click('[data-testid="listen-play"]');
		const offlineSettled = await page
			.waitForFunction(
				() => Boolean(document.querySelector('[data-testid="speech-unavailable"], [data-testid="listen-play"]')),
				{ timeout: 3000 },
			)
			.then(() => true)
			.catch(() => false);
		await page.click('[data-testid="listen-give-up"]');
		await page.waitForSelector('[data-testid="listen-continue"]', { timeout: 3000 });
		clientOfflineSettleMs = round1(performance.now() - startOffline);
		clientOfflineHung = !offlineSettled;

		interceptMode = "503";
		const startBroken = performance.now();
		await page.click('[data-testid="listen-continue"]');
		await page.waitForSelector('[data-testid="listen-play"]', { timeout: 3000 });
		const stillInteractive = await page.$('[data-testid="listen-give-up"]');
		clientBrokenSettleMs = round1(performance.now() - startBroken);
		clientBrokenHung = !stillInteractive;
	} finally {
		await page.close();
	}

	return {
		serverWarmDisk: summarize(warmDiskMs),
		serverEtagPresent: Boolean(etag),
		serverRevalidation: { status: revalStatus, ...summarize(revalMs) },
		serverNoTierFallback: { status: skipAllStatus, ...summarize(skipAllMs) },
		clientOfflineRecoveryMs: clientOfflineSettleMs,
		clientOfflineHung,
		client503RecoveryMs: clientBrokenSettleMs,
		client503Hung: clientBrokenHung,
	};
}

function formatReport(results) {
	const lines = [
		"## Audio & TTS Playback Benchmark",
		"",
		"| Flow | Samples | p50 (ms) | p95 (ms) | Mean (ms) | Max (ms) | `/api/tts` fetches |",
		"|---|---:|---:|---:|---:|---:|---:|",
		`| Lesson (12 reps) | ${results.lesson.repsMeasured} | ${results.lesson.actionToPlaying.p50} | ${results.lesson.actionToPlaying.p95} | ${results.lesson.actionToPlaying.mean} | ${results.lesson.actionToPlaying.max} | ${results.lesson.ttsFetches} |`,
		`| Review (10 cards) | ${results.review.cardsMeasured} | ${results.review.actionToPlaying.p50} | ${results.review.actionToPlaying.p95} | ${results.review.actionToPlaying.mean} | ${results.review.actionToPlaying.max} | ${results.review.ttsFetches} |`,
		`| Listen (advance) | ${results.listen.advancesMeasured} | ${results.listen.advanceToPlaying.p50} | ${results.listen.advanceToPlaying.p95} | ${results.listen.advanceToPlaying.mean} | ${results.listen.advanceToPlaying.max} | ${results.listen.ttsFetches} |`,
		`| Listen (replay) | ${results.listen.replayToPlaying.count} | ${results.listen.replayToPlaying.p50} | ${results.listen.replayToPlaying.p95} | ${results.listen.replayToPlaying.mean} | ${results.listen.replayToPlaying.max} | - |`,
		`| Read (inter-sentence gap) | ${results.read.interSentenceGap.count} | ${results.read.interSentenceGap.p50} | ${results.read.interSentenceGap.p95} | ${results.read.interSentenceGap.mean} | ${results.read.interSentenceGap.max} | ${results.read.ttsFetches} |`,
		`| Read (first Play all click) | 1 | ${results.read.firstClickToPlayingMs} | ${results.read.firstClickToPlayingMs} | ${results.read.firstClickToPlayingMs} | ${results.read.firstClickToPlayingMs} | - |`,
		`| Server \`/api/tts\` warm disk | ${results.offline.serverWarmDisk.count} | ${results.offline.serverWarmDisk.p50} | ${results.offline.serverWarmDisk.p95} | ${results.offline.serverWarmDisk.mean} | ${results.offline.serverWarmDisk.max} | - |`,
		`| Server \`/api/tts\` ETag (${results.offline.serverRevalidation.status}) | ${results.offline.serverRevalidation.count} | ${results.offline.serverRevalidation.p50} | ${results.offline.serverRevalidation.p95} | ${results.offline.serverRevalidation.mean} | ${results.offline.serverRevalidation.max} | - |`,
		`| Server no-tier fallback (${results.offline.serverNoTierFallback.status}) | ${results.offline.serverNoTierFallback.count} | ${results.offline.serverNoTierFallback.p50} | ${results.offline.serverNoTierFallback.p95} | ${results.offline.serverNoTierFallback.mean} | ${results.offline.serverNoTierFallback.max} | - |`,
		"",
		"### 50-Rep Leak & Cleanup Check",
		"",
		"| Metric | Value |",
		"|---|---:|",
		`| Reps completed | ${results.leak50.repsCompleted} |`,
		`| Inter-sentence gap p50 / p95 (ms) | ${results.leak50.interSentenceGap.p50} / ${results.leak50.interSentenceGap.p95} |`,
		`| Blob URLs created | ${results.leak50.createdBlobUrls} |`,
		`| Blob URLs revoked | ${results.leak50.revokedBlobUrls} |`,
		`| Live Blob URLs at end | ${results.leak50.liveBlobUrlsAtEnd} |`,
		`| Peak live Blob URLs | ${results.leak50.peakLiveBlobUrls} |`,
		`| Audio elements created | ${results.leak50.createdAudioElements} |`,
		`| Live Audio elements with \`src\` at end | ${results.leak50.liveAudioElementsWithSrc} |`,
		`| Peak live Audio elements with \`src\` | ${results.leak50.peakLiveAudioElements} |`,
		`| \`/api/tts\` fetches | ${results.leak50.ttsFetches} |`,
		`| Client offline / 503 recovery (ms) | ${results.offline.clientOfflineRecoveryMs} / ${results.offline.client503RecoveryMs} |`,
	];
	return lines.join("\n");
}

async function main() {
	const options = parseArgs(process.argv.slice(2));
	const chromePath = findChrome(options.chrome);
	if (!chromePath) {
		throw new Error("Chrome executable not found; set CHROME_PATH or pass --chrome");
	}
	if (!fs.existsSync(path.join(ROOT, ".next", "BUILD_ID"))) {
		throw new Error("Production build missing (.next/BUILD_ID); run `bun run build` first.");
	}

	const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "lanna-bench-audio-"));
	let serverPid;
	let browser;
	try {
		const seeded = seedBenchmarkSandbox(dataDir);
		const port = options.portOverride || (await freePort());
		const baseUrl = `http://127.0.0.1:${port}`;
		const nextBin = require.resolve("next/dist/bin/next");

		const server = spawn("node", [nextBin, "start", "-H", "127.0.0.1", "-p", String(port)], {
			cwd: ROOT,
			env: {
				...process.env,
				LANNA_DATA_DIR: dataDir,
				LANNA_AUTH_FILE: seeded.authFile,
				LANNA_PROFILE: "slovak",
				ELEVENLABS_API_KEY: "",
				PIPER_PATH: "",
			},
			stdio: ["ignore", "pipe", "pipe"],
		});
		serverPid = server.pid;
		await waitForServer(baseUrl);

		browser = await puppeteer.launch({
			executablePath: chromePath,
			headless: true,
			args: ["--autoplay-policy=no-user-gesture-required", "--mute-audio"],
		});

		const lesson = await benchLesson(browser, baseUrl);
		const review = await benchReview(browser, baseUrl, seeded.reviewAnswersBySentence);
		const listen = await benchListen(browser, baseUrl);
		const read = await benchRead(browser, baseUrl);
		const leak50 = await benchFiftyRepLeak(browser, baseUrl);
		const offline = await benchOfflineFallback(browser, baseUrl, seeded.sampleSentence);

		const results = { lesson, review, listen, read, leak50, offline };
		console.log(formatReport(results));
		if (options.jsonOut) {
			fs.mkdirSync(path.dirname(path.resolve(options.jsonOut)), { recursive: true });
			fs.writeFileSync(path.resolve(options.jsonOut), `${JSON.stringify(results, null, 2)}\n`, "utf-8");
		}
	} finally {
		if (browser) await browser.close();
		killProcessTree(serverPid);
		if (!options.keepDir) fs.rmSync(dataDir, { recursive: true, force: true });
	}
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
	main().catch((error) => {
		console.error(error instanceof Error ? (error.stack ?? error.message) : error);
		process.exit(1);
	});
}
