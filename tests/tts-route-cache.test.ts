import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, beforeEach, describe, it } from "node:test";

const TMP_DATA = fs.mkdtempSync(path.join(os.tmpdir(), "lanna-tts-route-"));
process.env.LANNA_DATA_DIR = TMP_DATA;
process.env.LANNA_PROFILE = "slovak";

const { GET } = await import("../app/api/tts/route.ts");
const { isNetworkFailure, resetTtsFailureState, ttsCacheKey, withRetries } = await import("../src/server/tts.ts");
const { resetWikiAudioCooldown, wikiClip } = await import("../src/server/wiki-audio.ts");
const { storeAudioClip } = await import("../src/store/corpus.ts");
const { reviewStatus } = await import("../src/server/review.ts");
const { reviewStore } = await import("../src/store/review.ts");

after(() => {
	resetTtsFailureState();
	fs.rmSync(TMP_DATA, { recursive: true, force: true });
});

beforeEach(() => {
	resetTtsFailureState();
	resetWikiAudioCooldown();
});

describe("TTS route caching and failover", () => {
	it("serves cached audio with immutable Cache-Control, ETag, and 304 Not Modified on revalidation", async () => {
		const text = "Skúšobná veta pre etag.";
		const key = ttsCacheKey({ text, lang: "sk", voice: "female" });
		const payload = Buffer.from("RIFF-fake-wav-payload");
		storeAudioClip({
			key,
			lang: "sk",
			voice: "female",
			tier: "piper",
			text,
			ext: "wav",
			data: payload,
		});

		const url = `http://127.0.0.1:3010/api/tts?lang=sk&text=${encodeURIComponent(text)}`;
		const first = await GET(new Request(url));
		assert.equal(first.status, 200);
		assert.equal(first.headers.get("cache-control"), "private, max-age=31536000, immutable");
		assert.equal(first.headers.get("content-type"), "audio/wav");
		const etag = first.headers.get("etag");
		assert.ok(etag && etag.startsWith('"') && etag.endsWith('"'));
		assert.deepEqual(Buffer.from(await first.arrayBuffer()), payload);

		const revalidated = await GET(new Request(url, { headers: { "if-none-match": etag } }));
		assert.equal(revalidated.status, 304);
		assert.equal(revalidated.headers.get("etag"), etag);
		assert.equal(revalidated.headers.get("cache-control"), "private, max-age=31536000, immutable");
		assert.equal((await revalidated.arrayBuffer()).byteLength, 0);

		const weakRevalidated = await GET(new Request(url, { headers: { "if-none-match": `W/${etag}` } }));
		assert.equal(weakRevalidated.status, 304);
	});

	it("returns 204 with no-store when all server TTS tiers are skipped", async () => {
		const url = "http://127.0.0.1:3010/api/tts?lang=sk&text=Neexistujuca+veta&skip=elevenlabs,edge,piper";
		const response = await GET(new Request(url));
		assert.equal(response.status, 204);
		assert.equal(response.headers.get("cache-control"), "no-store");
		assert.equal(response.headers.get("x-tts-fallback"), "browser");
	});

	it("deduplicates concurrent wikiClip fetches and cools down after network failure", async () => {
		const realFetch = globalThis.fetch;
		let fetchCalls = 0;
		let failNetwork = false;
		globalThis.fetch = (async () => {
			fetchCalls += 1;
			if (failNetwork) throw new TypeError("fetch failed: ENOTFOUND");
			await new Promise((resolve) => setTimeout(resolve, 15));
			return new Response(Buffer.from("wiki-audio-bytes"), { status: 200 });
		}) as typeof fetch;

		try {
			const [first, second] = await Promise.all([wikiClip("slovak", "sk", "súd"), wikiClip("slovak", "sk", "súd")]);
			assert.ok(first && second);
			assert.equal(first.file, second.file);
			assert.equal(fetchCalls, 1, "concurrent requests share one download");

			failNetwork = true;
			const failed = await wikiClip("slovak", "sk", "Je to dobrý človek.");
			assert.equal(failed, null);
			assert.equal(fetchCalls, 2);

			const cooledDown = await wikiClip("slovak", "sk", "Je to dobrý človek.");
			assert.equal(cooledDown, null);
			assert.equal(fetchCalls, 2, "cooldown prevents hammering offline host");

			const cachedHitDuringCooldown = await wikiClip("slovak", "sk", "súd");
			assert.ok(cachedHitDuringCooldown, "already-downloaded wiki clips still serve during cooldown");
		} finally {
			globalThis.fetch = realFetch;
		}
	});

	it("withRetries stops immediately on network failure while retrying transient stream drops", async () => {
		let networkAttempts = 0;
		await assert.rejects(
			() =>
				withRetries(
					async () => {
						networkAttempts += 1;
						throw new Error("getaddrinfo ENOTFOUND speech.platform.bing.com");
					},
					4,
					10,
					(error) => !isNetworkFailure(error),
				),
			/ENOTFOUND/,
		);
		assert.equal(networkAttempts, 1);

		let transientAttempts = 0;
		const recovered = await withRetries(
			async () => {
				transientAttempts += 1;
				if (transientAttempts < 3) throw new Error("no turn.end received");
				return "ok";
			},
			4,
			1,
			(error) => !isNetworkFailure(error),
		);
		assert.equal(recovered, "ok");
		assert.equal(transientAttempts, 3);
	});

	it("reviewStatus includes up to 3 upcoming sentences after next for audio prefetching", () => {
		const now = new Date("2026-12-07T12:00:00Z");
		const cards: Record<string, Parameters<typeof reviewStore.writeCards>[0][string]> = {};
		for (let index = 0; index < 5; index += 1) {
			const id = `word-${index}#0`;
			cards[id] = {
				id,
				slug: `word-${index}`,
				lemma: `slovo${index}`,
				gloss: `word ${index}`,
				sentence: `Veta číslo ${index}.`,
				translation: `Sentence number ${index}.`,
				answer: `číslo`,
				at: 5,
				state: "review",
				due: new Date(now.getTime() - (10 - index) * 60_000).toISOString(),
				reps: 1,
				lapses: 0,
				createdAt: now.toISOString(),
				lastReview: new Date(now.getTime() - 86_400_000).toISOString(),
				memory: { stability: 1.2, difficulty: 5 },
			};
		}
		reviewStore.writeCards(cards);
		const status = reviewStatus(now, 0, { mint: false });
		assert.equal(status.next?.card.sentence, "Veta číslo 0.");
		assert.deepEqual(status.upcomingSentences, ["Veta číslo 1.", "Veta číslo 2.", "Veta číslo 3."]);
	});
});
