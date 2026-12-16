import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import { setSoundOn } from "../components/lesson/sound.ts";
import {
	clearSpeechCache,
	clearSpeechNotice,
	prefetchSpeech,
	prefetchSpeechQueue,
	resetSpeechAudioForTests,
	speak,
	speechCacheStats,
	unlockSpeechAudio,
} from "../components/speech.tsx";
import { LANGUAGES } from "../src/core/language.ts";
import { patchGlobals } from "./helpers/globals.ts";

interface TrackedAudio {
	src: string;
	preload: string;
	playbackRate: number;
	volume: number;
	paused: boolean;
	onended: (() => void) | null;
	onerror: ((error: unknown) => void) | null;
	play(): Promise<void>;
	pause(): void;
	removeAttribute(name: string): void;
	load(): void;
}

const storage = new Map<string, string>();
const createdElements: TrackedAudio[] = [];
const activeBlobUrls = new Set<string>();
const revokeOrderChecks: string[] = [];
let createdBlobCount = 0;
let revokedBlobCount = 0;
let fetchCount = 0;
let failMode: "ok" | "204" | "503" | "network" = "ok";
let pendingFetchReleases: Array<() => void> = [];
let holdNextFetch = false;

class FakeAudioElement implements TrackedAudio {
	src: string;
	preload = "";
	playbackRate = 1;
	volume = 1;
	paused = true;
	onended: (() => void) | null = null;
	onerror: ((error: unknown) => void) | null = null;
	constructor(src: string) {
		this.src = src;
		createdElements.push(this);
	}
	play(): Promise<void> {
		this.paused = false;
		return Promise.resolve();
	}
	pause(): void {
		this.paused = true;
	}
	removeAttribute(name: string): void {
		if (name === "src") this.src = "";
	}
	load(): void {}
}

let blobSequence = 0;
const originalCreateObjectURL = URL.createObjectURL;
const originalRevokeObjectURL = URL.revokeObjectURL;

const restoreGlobals = patchGlobals({
	localStorage: {
		getItem: (key: string) => storage.get(key) ?? null,
		setItem: (key: string, value: string) => void storage.set(key, value),
		removeItem: (key: string) => void storage.delete(key),
	},
	Audio: FakeAudioElement,
	fetch: (async (input: string | URL | Request) => {
		const url = String(input);
		if (url.startsWith("/api/profile")) return new Response(JSON.stringify({ active: "slovak" }));
		fetchCount += 1;
		if (holdNextFetch) {
			holdNextFetch = false;
			await new Promise<void>((resolve) => pendingFetchReleases.push(resolve));
		}
		if (failMode === "network") throw new TypeError("fetch failed");
		if (failMode === "503") return new Response("offline", { status: 503 });
		if (failMode === "204") return new Response(null, { status: 204, headers: { "x-tts-fallback": "browser" } });
		return new Response(new Blob(["mp3-bytes"]), { status: 200, headers: { "x-tts-tier": "wiki" } });
	}) as typeof fetch,
});

URL.createObjectURL = () => {
	blobSequence += 1;
	const url = `blob:speech-test-${blobSequence}`;
	createdBlobCount += 1;
	activeBlobUrls.add(url);
	return url;
};

URL.revokeObjectURL = (url: string) => {
	revokedBlobCount += 1;
	const stillAttached = createdElements.some((element) => element.src === url);
	revokeOrderChecks.push(stillAttached ? `attached:${url}` : `detached:${url}`);
	activeBlobUrls.delete(url);
};

after(() => {
	resetSpeechAudioForTests();
	clearSpeechNotice();
	URL.createObjectURL = originalCreateObjectURL;
	URL.revokeObjectURL = originalRevokeObjectURL;
	restoreGlobals();
});

async function waitFor(check: () => boolean): Promise<void> {
	for (let step = 0; step < 200 && !check(); step += 1) {
		await new Promise((resolve) => setTimeout(resolve, 0));
	}
	assert.ok(check(), "condition did not become true");
}

beforeEach(() => {
	resetSpeechAudioForTests();
	clearSpeechNotice();
	storage.clear();
	createdElements.length = 0;
	activeBlobUrls.clear();
	revokeOrderChecks.length = 0;
	createdBlobCount = 0;
	revokedBlobCount = 0;
	fetchCount = 0;
	failMode = "ok";
	pendingFetchReleases = [];
	holdNextFetch = false;
	setSoundOn(true);
});

test("deduplicates concurrent prefetchSpeech and speak requests into one fetch", async () => {
	holdNextFetch = true;
	prefetchSpeech("Dobrý deň.", "sk");
	await waitFor(() => pendingFetchReleases.length === 1);

	const speaking = speak("Dobrý deň.", LANGUAGES.slovak);
	assert.equal(fetchCount, 1);

	pendingFetchReleases[0]!();
	await waitFor(() => createdElements.length === 1);
	createdElements[0]!.onended?.();
	await speaking;
	assert.equal(fetchCount, 1);
});

test("prefetched clip adopts the preloaded element and replays from cache with zero extra fetches", async () => {
	prefetchSpeech("Ako sa máš?", "sk");
	await waitFor(() => speechCacheStats().warmPreloads === 1);
	assert.equal(fetchCount, 1);
	assert.equal(createdElements.length, 1);

	const firstPlay = speak("Ako sa máš?", LANGUAGES.slovak);
	assert.equal(createdElements.length, 1, "adopts the warm preloaded element instead of creating a second");
	assert.equal(createdElements[0]!.paused, false);
	createdElements[0]!.onended?.();
	await firstPlay;
	assert.equal(createdElements[0]!.src, "", "detaches src on natural end");
	assert.equal(activeBlobUrls.size, 0, "revokes blob URL on natural end");

	const replay = speak("Ako sa máš?", LANGUAGES.slovak, { slow: true });
	assert.equal(fetchCount, 1, "replay reuses in-memory cached blob");
	assert.equal(createdElements.length, 2);
	assert.equal(createdElements[1]!.playbackRate, 0.7);
	createdElements[1]!.onended?.();
	await replay;
	assert.equal(activeBlobUrls.size, 0);
});

test("prefetched clip still adopts the warm preloaded element after unlockSpeechAudio", async () => {
	unlockSpeechAudio();
	await new Promise((resolve) => setTimeout(resolve, 0));
	assert.equal(createdElements.length, 1);
	const unlockedElement = createdElements[0]!;

	prefetchSpeech("Dobré ráno.", "sk");
	await waitFor(() => speechCacheStats().warmPreloads === 1);
	assert.equal(createdElements.length, 2);
	const preloadedElement = createdElements[1]!;

	const playing = speak("Dobré ráno.", LANGUAGES.slovak);
	assert.equal(createdElements.length, 2, "keeps the warm preloaded element instead of discarding it");
	assert.equal(preloadedElement.paused, false);
	assert.equal(unlockedElement.paused, true);
	preloadedElement.onended?.();
	await playing;
	assert.equal(activeBlobUrls.size, 0);
});

test("50 sequential reps keep cache bounded and leak 0 Blob URLs or attached HTMLAudioElements", async () => {
	for (let index = 0; index < 50; index += 1) {
		prefetchSpeechQueue([`Veta ${index + 1}`, `Veta ${index + 2}`, `Veta ${index + 3}`], "sk");
		const pending = speak(`Veta ${index}`, LANGUAGES.slovak);
		await waitFor(() => createdElements.some((element) => !element.paused));
		const activeElement = createdElements.find((element) => !element.paused)!;
		activeElement.onended?.();
		await pending;
		assert.ok(speechCacheStats().clips <= 24, `clip cache exceeded bound: ${speechCacheStats().clips}`);
		assert.ok(
			speechCacheStats().warmPreloads <= 4,
			`warm preload pool exceeded bound: ${speechCacheStats().warmPreloads}`,
		);
	}

	await waitFor(() => speechCacheStats().inFlight === 0);
	clearSpeechCache();

	const liveWithSrc = createdElements.filter((element) => element.src !== "").length;
	assert.equal(liveWithSrc, 0, "every HTMLAudioElement must drop src before revocation");
	assert.equal(activeBlobUrls.size, 0, "every created Blob URL must be revoked");
	assert.equal(createdBlobCount, revokedBlobCount);
	assert.ok(
		revokeOrderChecks.every((entry) => entry.startsWith("detached:")),
		`revoked a Blob URL while still attached: ${revokeOrderChecks.find((entry) => !entry.startsWith("detached:"))}`,
	);
});

test("offline and broken TTS settle cleanly without hanging when speechSynthesis has no voice", async () => {
	failMode = "network";
	const startedAt = Date.now();
	await speak("Offline veta", LANGUAGES.slovak);
	assert.ok(Date.now() - startedAt < 1000);

	failMode = "503";
	const started503 = Date.now();
	await speak("Broken server veta", LANGUAGES.slovak);
	assert.ok(Date.now() - started503 < 1000);
});
