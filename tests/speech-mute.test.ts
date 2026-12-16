import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import { setSoundOn, setVolume, volume } from "../components/lesson/sound.ts";
import {
	prefetchSpeech,
	resetSpeechAudioForTests,
	setSpeed,
	slowRate,
	speak,
	stopSpeaking,
	unlockSpeechAudio,
} from "../components/speech.tsx";
import { patchGlobals } from "./helpers/globals.ts";

// The sound switch is one switch for every page: when it is off, nothing
// plays, a clip still loading is dropped, and a clip already playing stops.
// Browser audio is faked here; the real calls are fetch and HTMLAudioElement.

interface FakeAudio {
	src: string;
	playbackRate: number;
	volume: number;
	paused: boolean;
	onended?: () => void;
	onerror?: () => void;
	play(): Promise<void>;
	pause(): void;
	removeAttribute(name: string): void;
	load(): void;
}

const store = new Map<string, string>();
const made: FakeAudio[] = [];
const loads: string[] = [];
const revoked: string[] = [];
const fetchedUrls: string[] = [];
let voiceCalls = 0;
let holdVoice = false;
let releases: Array<() => void> = [];
let allowedAudio: FakeAudio | null = null;

class FakeAudioElement implements FakeAudio {
	src: string;
	playbackRate = 1;
	volume = 1;
	paused = false;
	playsInline = false;
	attributes = new Map<string, string>();
	onended?: () => void;
	onerror?: () => void;
	constructor(src = "") {
		this.src = src;
		made.push(this);
	}
	play(): Promise<void> {
		if (allowedAudio && this !== allowedAudio) {
			return Promise.reject(new DOMException("Blocked outside gesture", "NotAllowedError"));
		}
		this.paused = false;
		return Promise.resolve();
	}
	pause(): void {
		this.paused = true;
	}
	setAttribute(name: string, value: string): void {
		this.attributes.set(name, value);
	}
	removeAttribute(name: string): void {
		if (name === "src") this.src = "";
		this.attributes.delete(name);
	}
	load(): void {
		loads.push(this.src);
	}
}

const originalCreateObjectURL = URL.createObjectURL;
const originalRevokeObjectURL = URL.revokeObjectURL;
const restoreGlobals = patchGlobals({
	localStorage: {
		getItem: (key: string) => store.get(key) ?? null,
		setItem: (key: string, value: string) => void store.set(key, value),
		removeItem: (key: string) => void store.delete(key),
	},
	Audio: FakeAudioElement,
	fetch: (async (input: string | URL | Request) => {
		const url = String(input);
		if (url.startsWith("/api/profile")) return new Response(JSON.stringify({ active: "slovak" }));
		fetchedUrls.push(url);
		voiceCalls++;
		if (holdVoice) await new Promise<void>((resolve) => releases.push(resolve));
		return new Response(new Blob(["mp3"]), { status: 200 });
	}) as typeof fetch,
});
URL.createObjectURL = () => "blob:test";
URL.revokeObjectURL = (url: string) => void revoked.push(`${url} while the element held "${made.at(-1)?.src ?? ""}"`);
after(() => {
	stopSpeaking();
	URL.createObjectURL = originalCreateObjectURL;
	URL.revokeObjectURL = originalRevokeObjectURL;
	restoreGlobals();
});

async function waitFor(check: () => boolean): Promise<void> {
	for (let i = 0; i < 200 && !check(); i++) await new Promise((r) => setTimeout(r, 0));
	assert.ok(check(), "condition never became true");
}

beforeEach(() => {
	resetSpeechAudioForTests();
	store.clear();
	made.length = 0;
	loads.length = 0;
	revoked.length = 0;
	fetchedUrls.length = 0;
	voiceCalls = 0;
	holdVoice = false;
	releases = [];
	allowedAudio = null;
});

test("muted: speak plays nothing and fetches no voice", async () => {
	setSoundOn(false);
	await speak("Ahoj");
	assert.equal(voiceCalls, 0);
	assert.equal(made.length, 0);
});

test("a clip still loading when the learner mutes never starts", async () => {
	setSoundOn(true);
	holdVoice = true;
	const pending = speak("Ahoj");
	await waitFor(() => releases.length === 1);
	setSoundOn(false);
	stopSpeaking();
	releases[0]!();
	await pending;
	assert.equal(made.length, 0);
});

test("stopping a clip mid-sentence silences it and settles the caller", async () => {
	setSoundOn(true);
	const pending = speak("Ahoj");
	await waitFor(() => made.length === 1);
	stopSpeaking();
	await pending;
	assert.equal(made[0]!.paused, true);
});

test("a stopped clip lets go of its source before the blob address is revoked", async () => {
	setSoundOn(true);
	const pending = speak("Ahoj");
	await waitFor(() => made.length === 1);
	stopSpeaking();
	await pending;
	assert.equal(made[0]!.src, "");
	assert.deepEqual(loads, [""]);
	assert.deepEqual(revoked, ['blob:test while the element held ""']);
});

test("a newer sentence stops the one before it", async () => {
	setSoundOn(true);
	void speak("Ahoj");
	await waitFor(() => made.length === 1);
	void speak("Dobrý deň");
	await waitFor(() => made.length === 2);
	assert.equal(made[0]!.paused, true);
	assert.equal(made[1]!.paused, false);
});

test("the snail plays slower than the speed setting, and leaves the setting alone", async () => {
	setSoundOn(true);
	setSpeed(1);
	void speak("Ahoj", undefined, { slow: true });
	await waitFor(() => made.length === 1);
	assert.equal(made[0]!.playbackRate, 0.7);
	// A second tap while the first is still playing used to save 0.75× as the speed for good.
	void speak("Ahoj", undefined, { slow: true });
	await waitFor(() => made.length === 2);
	stopSpeaking();
	assert.equal(store.get("lanna-tts-speed"), "1");
	void speak("Ahoj");
	await waitFor(() => made.length === 3);
	assert.equal(made[2]!.playbackRate, 1);
});

test("slow is always slower than the learner's own speed", () => {
	assert.equal(slowRate(1), 0.7);
	assert.equal(slowRate(1.25), 0.7);
	assert.ok(slowRate(0.75) < 0.75);
});

test("the volume setting reaches the spoken clip", async () => {
	setSoundOn(true);
	setVolume(0.5);
	void speak("Ahoj");
	await waitFor(() => made.length === 1);
	assert.equal(made[0]!.volume, 0.5);
});

test("a volume change reaches the clip that is already playing", async () => {
	setSoundOn(true);
	setVolume(1);
	void speak("Ahoj");
	await waitFor(() => made.length === 1);
	setVolume(0.3);
	assert.equal(made[0]!.volume, 0.3);
	stopSpeaking();
});

test("volume stays between 0 and 1, and a broken value reads as full", () => {
	setVolume(7);
	assert.equal(volume(), 1);
	setVolume(-1);
	assert.equal(volume(), 0);
	store.set("lanna-volume", "loud");
	assert.equal(volume(), 1);
});

test("prefetchSpeech forwards voice, gender, style, and prefer options", async () => {
	setSoundOn(true);
	prefetchSpeech("Ahoj", "sk", { gender: "male", prefer: "elevenlabs" });
	await waitFor(() => fetchedUrls.length === 1);
	const params = new URL(fetchedUrls[0]!, "http://localhost").searchParams;
	assert.equal(params.get("lang"), "sk");
	assert.equal(params.get("text"), "Ahoj");
	assert.equal(params.get("gender"), "male");
	assert.equal(params.get("prefer"), "elevenlabs");
});

test("unlockSpeechAudio primes one inline Audio element and replays on it after NotAllowedError", async () => {
	setSoundOn(true);
	unlockSpeechAudio();
	await new Promise((resolve) => setTimeout(resolve, 0));
	assert.equal(made.length, 1);
	assert.equal((made[0] as FakeAudioElement).playsInline, true);
	assert.equal(made[0]!.paused, true);
	allowedAudio = made[0]!;

	const first = speak("Ahoj");
	await waitFor(() => made[0]!.src === "blob:test" && !made[0]!.paused);
	made[0]!.onended?.();
	await first;

	const second = speak("Dobrý deň");
	await waitFor(() => made[0]!.src === "blob:test" && !made[0]!.paused);
	stopSpeaking();
	await second;
});
