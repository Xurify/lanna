/**
 * WATCH PINS (2026-10-28): a YouTube link becomes a guided
 * video — the link parsed, the caption formats read, the cues cut into
 * lines the ear can hold, the coverage and pre-teach pass, the record on
 * disk from a scripted engine (translation + questions), the watching
 * recorded (first-listen stats, XP, the deck), the daily plan and the
 * strand balance counting it.
 *
 * Runs under an isolated LANNA_DATA_DIR, so every app-module import is dynamic.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, describe, test } from "node:test";
import { createFauxCore, fauxAssistantMessage, type FauxResponseStep } from "@earendil-works/pi-ai";

const TMP_DATA = fs.mkdtempSync(path.join(os.tmpdir(), "lanna-watch-"));
process.env.LANNA_DATA_DIR = TMP_DATA;
process.env.LANNA_PROFILE = "slovak";

const { PATHS } = await import("../config.ts");
const core = await import("../src/core/watch.ts");
const { captionLanguageName } = await import("../src/core/language.ts");
const sentences = await import("../src/core/watch-sentences.ts");
const { dailyPlan, curriculumState } = await import("../src/core/curriculum.ts");
type UnitId = import("../src/core/lesson.ts").UnitId;
const { strandMinutes } = await import("../src/core/strands.ts");
const { QUESTION_PLAN } = await import("../src/core/reading.ts");
const watch = await import("../src/server/watch.ts");
const watchCaptions = await import("../src/server/watch-captions.ts");
const watchTracks = await import("../src/server/watch-tracks.ts");
const watchTranslate = await import("../src/server/watch-translate.ts");
const watchTranscribe = await import("../src/server/watch-transcribe.ts");
const watchGloss = await import("../src/server/watch-gloss.ts");
const { videoStore } = await import("../src/store/videos.ts");
const { storyStore } = await import("../src/store/stories.ts");
const { progressStore } = await import("../src/store/progress.ts");
const { reviewStore } = await import("../src/store/review.ts");
const { progressSummary } = await import("../src/server/lesson.ts");
const { usageReport } = await import("../src/server/usage-report.ts");

after(() => fs.rmSync(TMP_DATA, { recursive: true, force: true }));

const FIXTURE = fs.readFileSync(path.join(import.meta.dirname, "fixtures", "captions-sk.json3"), "utf-8");
const VTT = fs.readFileSync(path.join(import.meta.dirname, "fixtures", "captions-sk.vtt"), "utf-8");

function fauxEngine(steps: FauxResponseStep[]) {
	const faux = createFauxCore({ tokenSize: { min: 64, max: 64 } });
	faux.setResponses(steps);
	return { model: faux.getModel(), streamFn: faux.streamSimple };
}

// ─── Pure rules ─────────────────────────────────────────────────────────────

test("parseVideoUrl: watch, short, shorts, embed, bare id; nothing else", () => {
	for (const u of [
		"https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10s",
		"youtu.be/dQw4w9WgXcQ",
		"https://m.youtube.com/shorts/dQw4w9WgXcQ",
		"https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0",
		"dQw4w9WgXcQ",
		" https://music.youtube.com/watch?v=dQw4w9WgXcQ ",
	]) {
		assert.equal(core.parseVideoUrl(u), "dQw4w9WgXcQ", u);
	}
	for (const u of [
		"https://vimeo.com/12345",
		"https://www.youtube.com/",
		"not a link",
		"https://www.youtube.com/watch?v=short",
	])
		assert.equal(core.parseVideoUrl(u), null, u);
});

test("parseVideoUrl and isVideoId: a Spotify track is its own id, kept apart from YouTube's", () => {
	const spotifyId = "sp_0rgXffrQ2Fj9kCDotdURKQ";
	for (const u of [
		"https://open.spotify.com/track/0rgXffrQ2Fj9kCDotdURKQ?si=aa12017500d7499b",
		"open.spotify.com/intl-de/track/0rgXffrQ2Fj9kCDotdURKQ",
		"spotify:track:0rgXffrQ2Fj9kCDotdURKQ",
		spotifyId,
	]) {
		assert.equal(core.parseVideoUrl(u), spotifyId, u);
	}
	assert.equal(core.parseVideoUrl("https://open.spotify.com/album/0rgXffrQ2Fj9kCDotdURKQ"), null);
	assert.equal(core.isVideoId(spotifyId), true);
	assert.equal(core.isSpotifyId(spotifyId), true);
	assert.equal(core.isSpotifyId("dQw4w9WgXcQ"), false);
	assert.equal(core.videoUrl(spotifyId), "https://open.spotify.com/track/0rgXffrQ2Fj9kCDotdURKQ");
});

test("parseVideoUrl and isVideoId: a TikTok video is its own id, played from the downloaded clip", () => {
	const tiktokId = "tt_7699581270388428040";
	for (const u of [
		"https://www.tiktok.com/@zer0.day1/video/7699581270388428040",
		"https://www.tiktok.com/@zer0.day1/video/7699581270388428040?is_from_webapp=1&sender_device=pc",
		"tiktok.com/@some_user/video/7699581270388428040",
		"https://m.tiktok.com/v/7699581270388428040.html",
		"https://www.tiktok.com/embed/v2/7699581270388428040",
		tiktokId,
	]) {
		assert.equal(core.parseVideoUrl(u), tiktokId, u);
	}
	assert.equal(core.parseVideoUrl("https://www.tiktok.com/@zer0.day1"), null);
	assert.equal(core.isVideoId(tiktokId), true);
	assert.equal(core.isTikTokId(tiktokId), true);
	assert.equal(core.isDownloadedMediaId(tiktokId), true);
	assert.equal(core.isDownloadedMediaId("dQw4w9WgXcQ"), false);
	assert.equal(core.openOnLabel(tiktokId), "Open on TikTok");
	assert.equal(core.videoUrl(tiktokId), "https://www.tiktok.com/@/video/7699581270388428040");
	assert.equal(core.videoUrl(tiktokId, "@zer0.day1"), "https://www.tiktok.com/@zer0.day1/video/7699581270388428040");
	assert.equal(core.videoUrl(tiktokId, "Zero Day"), "https://www.tiktok.com/@/video/7699581270388428040");
	assert.equal(core.videoUrl("dQw4w9WgXcQ", "@someone"), "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
	assert.equal(core.tikTokHandleIn("https://www.tiktok.com/@zer0.day1/video/7699581270388428040?x=1"), "@zer0.day1");
	assert.equal(core.tikTokHandleIn("https://m.tiktok.com/v/7699581270388428040.html"), undefined);
});

test("the caption formats: json3 (rolling appends folded in), VTT, both XML shapes", () => {
	const json = core.parseJson3(FIXTURE);
	assert.equal(json.length, 20);
	assert.equal(json[0]!.text, "ahojte volám sa zuzana");
	assert.equal(json[0]!.start, 0);
	assert.equal(json[2]!.start, 6);
	const vtt = core.parseVtt(VTT);
	assert.equal(vtt.length, 3);
	assert.equal(vtt[1]!.start, 2.6);
	assert.equal(vtt[1]!.text, "A dnes vám ukážem Bratislavu!");
	const srv1 = core.parseTimedTextXml(
		'<?xml version="1.0"?><transcript><text start="1.5" dur="2">Dobr&#253; de&#328; &amp; vitajte</text><text start="4" dur="1.5">[Hudba]</text></transcript>',
	);
	assert.deepEqual(srv1, [{ start: 1.5, dur: 2, text: "Dobrý deň & vitajte" }]);
	const srv3 = core.parseTimedTextXml(
		'<timedtext format="3"><body><p t="1500" d="2000">Ahoj <s>svet</s></p></body></timedtext>',
	);
	assert.deepEqual(srv3, [{ start: 1.5, dur: 2, text: "Ahoj svet" }]);
	assert.equal(core.parseCaptions(FIXTURE).length, 20);
	assert.equal(core.parseCaptions(VTT).length, 3);
});

test("stripOverlap drops the tail a rolling caption repeats", () => {
	assert.equal(core.stripOverlap("ahoj ako sa máš", "ako sa máš dobre"), "dobre");
	assert.equal(core.stripOverlap("ahoj ako sa máš", "ahoj ako sa máš"), "");
	assert.equal(core.stripOverlap("ahoj", "svet"), "svet");
});

test("segmentCues: punctuation closes a line, the word and time limits cut long speech, a silence ends a line, times never run backwards", () => {
	const lines = core.segmentCues(core.parseJson3(FIXTURE));
	assert.ok(lines.length >= 18 && lines.length <= 22, `${lines.length} lines`);
	for (let i = 0; i < lines.length; i++) {
		const l = lines[i]!;
		assert.ok(l.end > l.start, `line ${i} has length`);
		assert.ok(l.sk.split(" ").length <= core.SEGMENT_MAX_WORDS);
		if (i > 0) assert.ok(l.start >= lines[i - 1]!.end - 0.001, `line ${i} starts after the previous ends`);
	}
	// Automatic captions carry no punctuation: YouTube's own cue breaks are
	// the phrase units, so each cue is a line (a two-word tail stays its own).
	assert.equal(lines.length, 20);
	assert.equal(lines[0]!.sk, "ahojte volám sa zuzana");
	assert.equal(lines[1]!.start, 2.6);
	// Punctuated captions cut at the sentence.
	const vtt = core.segmentCues(core.parseVtt(VTT));
	assert.deepEqual(
		vtt.map((l) => l.sk),
		["Ahojte, volám sa Zuzana.", "A dnes vám ukážem Bratislavu!", "Bratislava je hlavné mesto Slovenska."],
	);
	// A long run without punctuation is cut by words/time.
	const run = core.segmentCues([
		{ start: 0, dur: 30, text: Array.from({ length: 40 }, (_, i) => `slovo${i}`).join(" ") },
	]);
	assert.ok(run.length >= 3);
	assert.ok(run.every((l) => l.sk.split(" ").length <= core.SEGMENT_MAX_WORDS));
	// A gap ends a line even without punctuation.
	const gap = core.segmentCues([
		{ start: 0, dur: 1, text: "ahoj svet tu" },
		{ start: 5, dur: 1, text: "a ešte raz ahoj" },
	]);
	assert.equal(gap.length, 2);
});

test("segmentCues: a line cut inside a cue starts at its first word, from the track's word times or spread over the cue", () => {
	const timed = JSON.stringify({
		events: [
			{
				tStartMs: 0,
				dDurationMs: 3000,
				segs: [
					{ utf8: "a" },
					{ utf8: " b", tOffsetMs: 200 },
					{ utf8: " c", tOffsetMs: 400 },
					{ utf8: " d", tOffsetMs: 2000 },
					{ utf8: " e.", tOffsetMs: 2400 },
				],
			},
		],
	});
	const withTimes = core.segmentCues(core.parseJson3(timed), { maxWords: 3, minWords: 2 });
	assert.deepEqual(
		withTimes.map((l) => [l.sk, l.start]),
		[
			["a b c", 0],
			["d e.", 2],
		],
	);
	const spread = core.segmentCues([{ start: 0, dur: 4, text: "a b c d e f g h" }], { maxWords: 4, minWords: 2 });
	assert.deepEqual(
		spread.map((l) => l.start),
		[0, 2],
	);
});

test("segmentCues: a long sentence is cut at its comma or dash, a sentence about to end finishes on its line, and a short sentence stands alone", () => {
	const tiktok = JSON.stringify({
		events: [
			{
				tStartMs: 110,
				dDurationMs: 7700,
				segs: [
					{
						utf8: "Представь, что однажды абсолютно каждому человеку на Земле дали выбор – нажать красную или синюю кнопку.",
					},
				],
			},
			{
				tStartMs: 8010,
				dDurationMs: 6080,
				segs: [{ utf8: "Правила простые. Если ты нажимаешь синюю кнопку, ты голосуешь за спасение всех людей." }],
			},
		],
	});
	const lines = core.segmentCues(core.parseJson3(tiktok));
	assert.deepEqual(
		lines.map((l) => l.sk),
		[
			"Представь, что однажды абсолютно каждому человеку на Земле дали выбор",
			"– нажать красную или синюю кнопку.",
			"Правила простые.",
			"Если ты нажимаешь синюю кнопку, ты голосуешь за спасение всех людей.",
		],
	);
	// One block of text has no word times: the cue's span is spread over its words.
	assert.ok(lines[1]!.start > 4 && lines[1]!.start < 6, `${lines[1]!.start}`);
	// 87 characters, but the sentence ends one word past the limit: it finishes here.
	const finish = core.segmentCues([
		{ start: 0, dur: 7, text: "Но если синюю кнопку нажмут 50% или меньше, все, кто выбрал синюю, погибнут." },
	]);
	assert.equal(finish.length, 1);
});

test("segmentCues: a pause between words ends a line, but not just before the sentence's last word; a word left alone joins its line", () => {
	const timed = (words: Array<[string, number]>) =>
		core.parseJson3(
			JSON.stringify({
				events: [
					{
						tStartMs: 0,
						dDurationMs: 10_000,
						segs: words.map(([w, ms], i) => ({ utf8: i ? ` ${w}` : w, tOffsetMs: ms })),
					},
				],
			}),
		);
	const pause = core.segmentCues(
		timed([
			["ja", 0],
			["som", 300],
			["doma", 600],
			["a", 2000],
			["ty", 2300],
			["si", 2600],
			["vonku.", 2900],
		]),
	);
	assert.deepEqual(
		pause.map((l) => l.sk),
		["ja som doma", "a ty si vonku."],
	);
	const tail = core.segmentCues(
		timed([
			["ja", 0],
			["som", 300],
			["dnes", 600],
			["doma.", 1700],
		]),
	);
	assert.deepEqual(
		tail.map((l) => l.sk),
		["ja som dnes doma."],
	);
	// "prídem." alone after a cut at the word limit goes back to its sentence.
	const alone = core.segmentCues([{ start: 0, dur: 4, text: "zajtra ráno o ôsmej prídem." }], {
		maxWords: 4,
		minWords: 2,
	});
	assert.ok(alone.every((l) => l.sk.split(" ").length > 1));
});

test("cuesToJson3: a transcript's word times survive the cache; a cue of one block keeps its words untimed", () => {
	const cues = [
		{ start: 1, dur: 2, text: "ja som doma.", at: [1, 1.4, 1.9] },
		{ start: 4, dur: 1, text: "Ahoj svet." },
	];
	const back = core.parseJson3(core.cuesToJson3(cues));
	assert.deepEqual(
		back.map((c) => c.text),
		["ja som doma.", "Ahoj svet."],
	);
	assert.deepEqual(
		back[0]!.at!.map((t) => Math.round(t * 100) / 100),
		[1, 1.4, 1.9],
	);
	assert.equal(back[1]!.at, undefined);
});

test("segmentCues: a new speaker (YouTube's >>) always starts a new line, and a lone word never joins the other speaker", () => {
	const json3 = JSON.stringify({
		events: [
			{
				tStartMs: 0,
				dDurationMs: 3000,
				segs: [
					{ utf8: "Ty" },
					{ utf8: " si", tOffsetMs: 300 },
					{ utf8: " chcel", tOffsetMs: 600 },
					{ utf8: " spraviť", tOffsetMs: 900 },
					{ utf8: " ten", tOffsetMs: 1300 },
					{ utf8: " >> Chcel", tOffsetMs: 1600, isSpeakerChange: 1 },
					{ utf8: " som", tOffsetMs: 1900 },
					{ utf8: " spraviť,", tOffsetMs: 2200 },
					{ utf8: " že", tOffsetMs: 2500 },
				],
			},
			{ tStartMs: 3000, dDurationMs: 1000, segs: [{ utf8: ">> Čo?" }] },
			{ tStartMs: 4000, dDurationMs: 2000, segs: [{ utf8: ">> Secret Stage a ďalšia časť." }] },
		],
	});
	const cues = core.parseJson3(json3);
	assert.deepEqual(cues[0]!.turns, [5]);
	assert.equal(cues[0]!.text, "Ty si chcel spraviť ten Chcel som spraviť, že");
	assert.equal(cues[0]!.at!.length, 9);
	assert.deepEqual(
		core.segmentCues(cues).map((l) => l.sk),
		["Ty si chcel spraviť ten", "Chcel som spraviť, že", "Čo?", "Secret Stage a ďalšia časť."],
	);
	assert.deepEqual(
		core.parseJson3(core.cuesToJson3(cues)).map((c) => c.turns),
		[[5], [0], [0]],
	);
	const vtt = "WEBVTT\n\n00:00:00.000 --> 00:00:02.000\n>> Ahoj, ako sa máš? >> Dobre.\n";
	assert.deepEqual(
		core.segmentCues(core.parseVtt(vtt)).map((l) => l.sk),
		["Ahoj, ako sa máš?", "Dobre."],
	);
});

test("coverageBand, watchXp, watchMinutes, listeningSpeed, parseTranslations", () => {
	assert.equal(core.coverageBand(0.96).band, "comfortable");
	assert.equal(core.coverageBand(0.9).band, "stretch");
	assert.equal(core.coverageBand(0.83).band, "hard");
	assert.equal(core.coverageBand(0.5).band, "too-hard");
	assert.equal(core.watchXp(20, 10, 5, 3, false), 20 + 20 + 5 + 15);
	assert.equal(core.watchXp(20, 10, 5, 3, true), 20 + 5 + 15);
	assert.equal(core.watchMinutes(60), 3);
	assert.equal(core.watchMinutes(600), 15);
	assert.equal(core.watchMinutes(3600), 20);
	const speed = core.listeningSpeed([
		{ i: 0, words: 10, sec: 4, replays: 0, slow: false, revealed: false, got: "first" },
		{ i: 1, words: 8, sec: 4, replays: 1, slow: false, revealed: false, got: "after" },
		{ i: 2, words: 12, sec: 6, replays: 0, slow: false, revealed: false, got: "first" },
	]);
	assert.equal(speed.wpmFirst, 132);
	assert.equal(speed.wpmAll, 129);
	assert.equal(Math.round(speed.shareFirst * 100), 67);
	assert.deepEqual(core.parseTranslations('Sure: {"t": ["Hi", "Bye"]}', 2), ["Hi", "Bye"]);
	assert.deepEqual(core.parseTranslations('["Hi", "Bye"]', 2), ["Hi", "Bye"]);
	assert.throws(() => core.parseTranslations('{"t": ["Hi"]}', 2), /1 translations for 2/);
	assert.equal(core.formatClock(3725), "1:02:05");
	assert.equal(core.formatClock(65), "1:05");
});

test("dailyPlan: a waiting video is a Watch task; none when nothing waits", () => {
	const state = curriculumState({}, "B2");
	const base = {
		state,
		evidence: {},
		day: { units: {}, reviews: 0, blitz: 0, talks: 0, stories: 0, tutors: 0 },
		review: { due: 0, newLeft: 0, available: false },
		minutesPerDay: 60,
		next: state.chapters[0]!.units[0]!.id as UnitId,
		dayOfYear: 1,
	};
	const without = dailyPlan(base);
	assert.ok(!without.tasks.some((t) => t.id === "watch"));
	const foreign = dailyPlan({
		...base,
		watch: { id: "CZCZCZCZCZC", title: "Česky", minutes: 4, captionLang: "Czech" },
	});
	assert.match(
		foreign.tasks.find((t) => t.id === "watch")!.line,
		/^Czech captions/,
		"no known-word share for foreign captions that were not measured",
	);
	const estimate = dailyPlan({
		...base,
		watch: { id: "CZCZCZCZCZC", title: "Česky", minutes: 4, coverage: 0.84, estimated: true },
	});
	assert.match(estimate.tasks.find((t) => t.id === "watch")!.line, /^About 84 of every 100 words known/);
	const withVideo = dailyPlan({
		...base,
		watch: { id: "dQw4w9WgXcQ", title: "Bratislava", minutes: 4, coverage: 0.91 },
	});
	const task = withVideo.tasks.find((t) => t.id === "watch");
	assert.ok(task);
	assert.equal(task.href, "/watch?id=dQw4w9WgXcQ");
	assert.match(task.line, /91 of every 100/);
	assert.equal(task.done, false);
	const done = dailyPlan({
		...base,
		day: { ...base.day, watches: 1 },
		watch: { id: "dQw4w9WgXcQ", title: "Bratislava", minutes: 4, coverage: 0.91 },
	});
	assert.equal(done.tasks.find((t) => t.id === "watch")!.done, true);
	assert.equal(strandMinutes({ watches: 2 }).input, 16);

	const tight = { ...base, minutesPerDay: 15 };
	const long = { id: "dQw4w9WgXcQ", title: "Bratislava", minutes: 20, coverage: 0.91 };
	const notPicked = dailyPlan({ ...tight, watch: long });
	assert.ok(!notPicked.tasks.some((t) => t.id === "watch"), "a long video the plan chose is cut on a short day");
	const picked = dailyPlan({ ...tight, watch: { ...long, chosen: true } });
	assert.ok(
		picked.tasks.some((t) => t.id === "watch"),
		"a video the learner picked is kept",
	);
	assert.deepEqual(
		picked.tasks.filter((t) => t.id !== "watch").map((t) => t.id),
		notPicked.tasks.map((t) => t.id),
		"and it does not push the other strands out",
	);
});

test("extractJsonAfter reads a player response out of a watch page whole", () => {
	const html = `<script>var ytInitialPlayerResponse = {"videoDetails":{"title":"A \\"quoted\\" {title}","lengthSeconds":"61"},"captions":{"playerCaptionsTracklistRenderer":{"captionTracks":[{"baseUrl":"https://x/?v=1","languageCode":"sk","kind":"asr"}]}}};var other = 1;</script>`;
	const got = watchCaptions.extractJsonAfter(html, /ytInitialPlayerResponse\s*=\s*/) as {
		videoDetails: { title: string };
	};
	assert.equal(got.videoDetails.title, 'A "quoted" {title}');
	assert.equal(
		watchCaptions.pickTrack([
			{ baseUrl: "a", languageCode: "en" },
			{ baseUrl: "b", languageCode: "sk", kind: "asr" },
			{ baseUrl: "c", languageCode: "sk-SK" },
		])!.baseUrl,
		"c",
	);
	assert.equal(watchCaptions.pickTrack([{ baseUrl: "a", languageCode: "en" }]), null);
});

test("pickTrack: Slovak first, Czech only when there is no Slovak, a human track before an automatic one in each language", () => {
	const csHuman = { baseUrl: "cs", languageCode: "cs" };
	const csAsr = { baseUrl: "cs-asr", languageCode: "cs", kind: "asr" };
	const skAsr = { baseUrl: "sk-asr", languageCode: "sk", kind: "asr" };
	const en = { baseUrl: "en", languageCode: "en" };
	assert.equal(watchCaptions.pickTrack([csHuman, skAsr], ["sk", "cs"])!.baseUrl, "sk-asr");
	assert.equal(watchCaptions.pickTrack([csAsr, csHuman, en], ["sk", "cs"])!.baseUrl, "cs");
	assert.equal(watchCaptions.pickTrack([en, csAsr], ["sk", "cs"])!.baseUrl, "cs-asr");
	assert.equal(watchCaptions.pickTrack([csHuman]), csHuman, "the default list takes Czech after Slovak");
	assert.equal(watchCaptions.pickTrack([csHuman], ["sk"]), null);
});

test("spokenLanguage: the automatic track names the spoken language; human tracks alone only when they agree", () => {
	const ru = { baseUrl: "ru", languageCode: "ru" };
	const ruAsr = { baseUrl: "ru-asr", languageCode: "ru", kind: "asr" };
	const en = { baseUrl: "en", languageCode: "en" };
	assert.equal(watchTracks.spokenLanguage([ruAsr]), "ru");
	assert.equal(
		watchTracks.spokenLanguage([en, ruAsr, { baseUrl: "sk", languageCode: "sk" }]),
		"ru",
		"a translated human track does not change what is spoken",
	);
	assert.equal(watchTracks.spokenLanguage([ru, { baseUrl: "ru-RU", languageCode: "ru-RU" }]), "ru");
	assert.equal(watchTracks.spokenLanguage([ru, en]), null, "two human languages could be a translation");
	assert.equal(watchTracks.spokenLanguage([]), null);
});

test("elsewhereProfile: a video spoken in another ready profile of the learner's, never the running one", () => {
	const languages = path.join(TMP_DATA, "languages");
	const make = (id: string, tag: string, english: string, lexicon: boolean) => {
		fs.mkdirSync(path.join(languages, id), { recursive: true });
		fs.writeFileSync(
			path.join(languages, id, "language.json"),
			JSON.stringify({ id, tag, code: tag.split("-")[0], endonym: english, english }),
		);
		fs.writeFileSync(path.join(languages, id, "course.json"), JSON.stringify({ language: id }));
		if (lexicon) fs.writeFileSync(path.join(languages, id, "lexicon.json"), "{}");
	};
	make("russian", "ru-RU", "Russian", true);
	make("estonian", "et-EE", "Estonian", false);
	const asr = (languageCode: string) => [{ baseUrl: languageCode, languageCode, kind: "asr" }];
	assert.deepEqual(watchTracks.elsewhereProfile(asr("ru")), { profile: "russian", english: "Russian" });
	assert.equal(watchTracks.elsewhereProfile(asr("et")), null, "a profile without its words is not offered");
	assert.equal(watchTracks.elsewhereProfile(asr("sk")), null, "the running language is not elsewhere");
	assert.equal(watchTracks.elsewhereProfile(asr("de")), null, "a language the learner does not study");
});

test("notThisLanguage: a track spoken in another language is refused, naming the ready profile it belongs in", () => {
	const languages = path.join(TMP_DATA, "languages");
	const make = (id: string, tag: string, english: string, lexicon: boolean) => {
		fs.mkdirSync(path.join(languages, id), { recursive: true });
		fs.writeFileSync(
			path.join(languages, id, "language.json"),
			JSON.stringify({ id, tag, code: tag.split("-")[0], endonym: english, english }),
		);
		fs.writeFileSync(path.join(languages, id, "course.json"), JSON.stringify({ language: id }));
		if (lexicon) fs.writeFileSync(path.join(languages, id, "lexicon.json"), "{}");
	};
	make("russian", "ru-RU", "Russian", true);
	make("estonian", "et-EE", "Estonian", false);
	const track = { title: "Серая звёздочка", durationSec: 911 };
	const russian = watchTracks.notThisLanguage("ru", track);
	assert.equal(russian.message, "This video is in Russian, not Slovak or Czech. It belongs in your Russian profile.");
	assert.deepEqual(russian.elsewhere, { profile: "russian", english: "Russian" });
	assert.equal(russian.canTranscribe, false, "a transcript in the wrong language is not offered again");
	const estonian = watchTracks.notThisLanguage("et", track);
	assert.equal(
		estonian.message,
		"This video is in Estonian, not Slovak or Czech.",
		"no profile is named when its words are not ready",
	);
	assert.equal(estonian.elsewhere, null);
});

test("captionLanguageName: the profile's language and its Czech fallback by name, anything else by code", () => {
	assert.equal(captionLanguageName("sk"), "Slovak");
	assert.equal(captionLanguageName("cs"), "Czech");
	assert.equal(
		captionLanguageName("ru"),
		"Russian",
		"a language in the catalog is named even when no profile has it yet",
	);
	assert.equal(captionLanguageName("de"), "de");
});

// ─── The record, on a scripted engine ───────────────────────────────────────

const lines = core.segmentCues(core.parseJson3(FIXTURE));
const TRANSLATIONS = lines.map((l, i) => `Line ${i + 1}: ${l.sk.split(" ").slice(0, 3).join(" ")}`);
const QUESTIONS = {
	questions: [
		{ kind: "recall", q: "Ako sa volá sprievodkyňa?", options: ["Zuzana", "Mária", "Eva"], answer: 0 },
		{ kind: "recall", q: "Kde bývajú jej rodičia?", options: ["V Petržalke", "Na hrade", "V Rakúsku"], answer: 0 },
		{
			kind: "inference",
			q: "Prečo idú večer do divadla?",
			options: ["Hrá tam jej sestra", "Je tam kaviareň", "Je zima"],
			answer: 0,
		},
		{ kind: "vocab", q: "Čo znamená „sídlisko“?", options: ["Časť mesta s panelákmi", "Hrad", "Kaviareň"], answer: 0 },
	],
};

const captions = async (id: string) => ({
	meta: { id, title: "Bratislava za jeden deň", channel: "Zuzana vlogs", durationSec: 58 },
	cues: core.parseJson3(FIXTURE),
	source: { kind: "auto-captions" as const, trackLang: "sk", via: "test" as const },
	raw: { ext: "json" as const, text: FIXTURE },
});

describe("a video on a scripted engine", () => {
	const url = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";

	test("prepareVideo: lines cut, translated in one call, glossed, pre-taught, questioned, kept", async () => {
		const engine = fauxEngine([
			fauxAssistantMessage(JSON.stringify({ t: TRANSLATIONS })),
			fauxAssistantMessage(JSON.stringify(QUESTIONS)),
		]);
		const v = await watch.prepareVideo(url, {
			engine,
			model: "faux:watch",
			captions,
			now: new Date("2026-10-28T10:00:00Z"),
		});
		assert.equal(v.id, "dQw4w9WgXcQ");
		assert.equal(v.title, "Bratislava za jeden deň");
		assert.equal(v.segments.length, lines.length);
		assert.equal(v.segments[0]!.en, TRANSLATIONS[0]);
		assert.ok(v.segments.every((s, i) => s.i === i && s.tokens.length > 0));
		// Glossed against the lexicon: "mesto" is a dictionary word.
		const mesto = v.segments.flatMap((s) => s.tokens).find((t) => t.text === "mesto");
		assert.ok(mesto?.slug, "mesto resolves to a lexicon entry");
		assert.ok(
			v.expected! <= 1 && v.coverage >= 0 && v.coverage < v.expected!,
			`an empty deck knows less (${v.coverage}) than the beginner set adds (${v.expected})`,
		);
		assert.ok(v.wordCount > 60);
		// As many as the plan at the learner's level asks for (A1: three).
		assert.equal(v.questions.length, QUESTION_PLAN[v.level].count);
		assert.equal(v.questions[2]!.kind, "inference");
		assert.ok(v.preTeach.length <= core.PRE_TEACH_MAX);
		for (const w of v.preTeach) assert.ok(w.gloss && w.count >= 1 && w.example);
		// A word used twice comes before one used once.
		const counts = v.preTeach.map((w) => w.count);
		assert.deepEqual(
			counts,
			[...counts].sort((a, b) => b - a),
		);
		assert.equal(v.usage.model, "faux:watch");
		assert.equal(v.usage.steps.length, 2);
		assert.equal(v.source.kind, "auto-captions");
		// On disk: the record, the index line, the raw track, the README.
		assert.ok(fs.existsSync(path.join(PATHS.media, "dQw4w9WgXcQ.json")));
		assert.ok(fs.existsSync(path.join(PATHS.media, "captions", "dQw4w9WgXcQ.sk.json")));
		assert.ok(fs.existsSync(path.join(PATHS.media, "README.md")));
		const index = videoStore.list();
		assert.equal(index.length, 1);
		assert.equal(index[0]!.segments, lines.length);
		assert.equal(index[0]!.model, "faux:watch");
	});

	test("a video kept under an older measuring rule is measured again from its stored lines, with no model call", () => {
		const fresh = videoStore.get("dQw4w9WgXcQ")!;
		assert.equal(fresh.measure, core.MEASURE_VERSION);
		const old = {
			...fresh,
			coverage: 0.99,
			expected: undefined,
			measure: undefined,
			segments: fresh.segments.map((s) => ({ ...s, tokens: s.tokens.map(({ fresh: _f, assumed: _a, ...t }) => t) })),
		};
		videoStore.put(old as typeof fresh);
		assert.equal(videoStore.list().find((e) => e.id === fresh.id)!.measure, undefined);
		const lib = watch.videoLibrary();
		const entry = lib.find((e) => e.id === fresh.id)!;
		assert.equal(entry.measure, core.MEASURE_VERSION);
		assert.equal(entry.coverage, fresh.coverage, "the share is back to what the rule gives");
		const again = watch.currentVideo(fresh.id)!;
		assert.equal(again.expected, fresh.expected);
		assert.ok(
			again.segments.flatMap((s) => s.tokens).some((t) => t.fresh || t.assumed),
			"the words are marked again",
		);
	});

	test("a kept video's channel links to its id: from the record, else the picks' check of the same video, else a saved creator of the same name", async () => {
		const { discoverStore } = await import("../src/store/discover.ts");
		const id = "dQw4w9WgXcQ";
		const kept = videoStore.get(id)!;
		const CH = "UC" + "a".repeat(22);
		const CH2 = "UC" + "b".repeat(22);
		videoStore.put({ ...kept, channel: "Rick", channelId: undefined });
		assert.equal(watch.videoLibrary().find((e) => e.id === id)!.channelId, undefined, "nothing says whose it is");
		discoverStore.putCreators({
			creators: [{ id: CH2, name: "Rick", addedAt: "2026-11-07T00:00:00Z", from: "link" }],
			keepReady: true,
		});
		assert.equal(watch.videoLibrary().find((e) => e.id === id)!.channelId, CH2, "a saved creator of the same name");
		discoverStore.putScans({
			[id]: {
				id,
				title: "t",
				channelId: CH,
				durationSec: 100,
				scannedAt: "2026-11-07T00:00:00Z",
				tracks: [],
				spoken: "yes",
				sources: [],
			},
		});
		assert.equal(watch.currentVideo(id)!.channelId, CH, "the check of the same video wins");
		videoStore.put({ ...kept, channel: "Rick", channelId: CH2 });
		assert.equal(watch.videoLibrary().find((e) => e.id === id)!.channelId, CH2, "the record's own id wins over both");
		discoverStore.putScans({});
		discoverStore.putCreators({ creators: [], keepReady: true });
		videoStore.put(kept);
	});

	test("a kept video is reused without a model call; the plan shows it as the Watch task", async () => {
		const engine = fauxEngine([]); // any call would fail
		const again = await watch.prepareVideo("youtu.be/dQw4w9WgXcQ", { engine, captions });
		assert.equal(again.title, "Bratislava za jeden deň");
		const state = watch.watchState();
		assert.equal(state.library.length, 1);
		assert.equal(state.library[0]!.watches, 0);
		assert.equal(watch.pendingVideo()!.id, "dQw4w9WgXcQ");
		const task = progressSummary().plan.tasks.find((t) => t.id === "watch");
		assert.ok(task, "the daily plan carries the waiting video");
		assert.equal(task.href, "/watch?id=dQw4w9WgXcQ");
		assert.equal(usageReport().videos.count, 1);
	});

	test("a translation with the wrong count is asked for once more", async () => {
		const engine = fauxEngine([
			fauxAssistantMessage(JSON.stringify({ t: TRANSLATIONS.slice(1) })),
			fauxAssistantMessage(JSON.stringify({ t: TRANSLATIONS })),
			fauxAssistantMessage(JSON.stringify(QUESTIONS)),
		]);
		const v = await watch.prepareVideo("https://youtu.be/AAAAAAAAAAA", {
			engine,
			model: "faux:watch",
			captions,
			now: new Date("2026-10-28T11:00:00Z"),
		});
		assert.equal(v.usage.steps.length, 3);
		assert.equal(v.segments[0]!.en, TRANSLATIONS[0]);
	});

	test("the video picked for today is the Watch task; a pick from another day is not", async () => {
		const { dayKey } = await import("../src/core/review.ts");
		const watchHref = () => progressSummary().plan.tasks.find((t) => t.id === "watch")?.href;
		const [older, newer] = videoStore.list().map((e) => e.id);
		assert.equal(watchHref(), `/watch?id=${newer}`, "with no pick, the newest not watched");
		videoStore.choose(dayKey(new Date()), older!);
		assert.equal(watchHref(), `/watch?id=${older}`);
		const long = { ...videoStore.get(older!)!, durationSec: 3600 };
		videoStore.put(long);
		assert.equal(watchHref(), `/watch?id=${older}`, "a long pick is kept past the day's minutes");
		videoStore.choose("2000-01-01", older!);
		assert.equal(watchHref(), `/watch?id=${newer}`);
	});

	test("recordWatch: the day's watching, XP, the first-listen stats, the words into the deck, the log the milestone page reads", () => {
		const v = videoStore.get("dQw4w9WgXcQ")!;
		const stats = v.segments.map((s, i) => ({
			i,
			words: s.tokens.filter((t) => t.word).length,
			sec: Math.round((s.end - s.start) * 100) / 100,
			replays: i % 4 === 1 ? 1 : 0,
			slow: i % 5 === 2,
			revealed: i % 7 === 3,
			got:
				i % 4 === 1 || i % 5 === 2 || i % 7 === 3 ? ("after" as const) : i === 6 ? ("no" as const) : ("first" as const),
		}));
		const before = Object.keys(reviewStore.readCards()).length;
		const answers = v.questions.map((q, i) => (i === 1 ? (q.answer + 1) % q.options.length : q.answer));
		const out = watch.recordWatch(
			{
				videoId: v.id,
				mode: "step",
				stats,
				answers,
				tapped: [v.segments[1]!.tokens.find((t) => t.slug)!.slug!],
				ms: 6 * 60_000,
				tz: 0,
			},
			new Date("2026-10-28T12:00:00Z"),
		);
		assert.equal(out.total, v.questions.length);
		assert.equal(out.correct, v.questions.length - 1);
		assert.equal(out.gotFirst, stats.filter((s) => s.got === "first").length);
		assert.equal(out.missed, 1);
		assert.equal(out.rewatch, false);
		assert.equal(out.xp, core.watchXp(v.segments.length, out.gotFirst, out.gotAfter, out.correct, false));
		assert.ok(out.queued.length >= 1, "the pre-taught and tapped words went to the deck");
		assert.ok(Object.keys(reviewStore.readCards()).length > before);
		const p = progressStore.read();
		assert.equal(p.days["2026-10-28"]!.watches, 1);
		assert.equal(p.days["2026-10-28"]!.xp, out.xp);
		assert.equal(p.days["2026-10-28"]!.minutes, 6);
		const log = videoStore.watches();
		assert.equal(log.length, 1);
		assert.equal(log[0]!.videoId, v.id);
		assert.equal(log[0]!.mode, "step");
		assert.equal(log[0]!.stats.length, v.segments.length);
		assert.equal(log[0]!.stats[6]!.got, "no");
		assert.deepEqual(log[0]!.answers, answers);
		// The library knows, and the plan no longer asks.
		const lib = watch.videoLibrary().find((e) => e.id === v.id)!;
		assert.equal(lib.watches, 1);
		assert.equal(lib.lastScore!.correct, out.correct);
		assert.ok(lib.lastGotFirst! > 0);
		assert.equal(watch.pendingVideo()!.id, "AAAAAAAAAAA", "the other, unwatched video waits");
		assert.equal(out.summary.plan.tasks.find((t) => t.id === "watch")!.done, true);
		// The watching's own 6 measured minutes, not the plan's 8.
		assert.equal(out.summary.balance.minutes.input, 6);
		// A rewatch earns the bonuses only.
		const twice = watch.recordWatch(
			{ videoId: v.id, mode: "flow", stats: [], answers: v.questions.map((q) => q.answer), tapped: [] },
			new Date("2026-10-29T12:00:00Z"),
		);
		assert.equal(twice.rewatch, true);
		assert.equal(twice.xp, v.questions.length * 5);
	});
});

test("recordWatch counts the measured playing time, and the log keeps the minutes the day counted", () => {
	const v = videoStore.get("dQw4w9WgXcQ")!;
	const answers = v.questions.map((q) => q.answer);
	watch.recordWatch(
		{ videoId: v.id, mode: "flow", stats: [], answers, tapped: [], ms: 60 * 60_000, activeMs: 5 * 60_000, tz: 0 },
		new Date("2026-11-04T12:00:00Z"),
	);
	watch.recordWatch(
		{ videoId: v.id, mode: "flow", stats: [], answers, tapped: [], ms: 4 * 3_600_000, activeMs: 3 * 3_600_000, tz: 0 },
		new Date("2026-11-04T13:00:00Z"),
	);
	const log = videoStore.watches().filter((w) => w.day === "2026-11-04");
	assert.deepEqual(
		log.map((w) => [w.activeMs, w.ms, w.minutes]),
		[
			[5 * 60_000, 60 * 60_000, 5],
			[3 * 3_600_000, 4 * 3_600_000, 90],
		],
	);
	assert.equal(progressStore.read().days["2026-11-04"]!.minutesBy!.watch, 95);
});

const czechCaptions = async (id: string) => ({
	...(await captions(id)),
	source: { kind: "auto-captions" as const, trackLang: "cs", via: "test" as const },
});

test("Prepare in the background answers once the lines are being translated, and the task finishes the video", async () => {
	// A slow model: the translation streams for a moment, and the answer must not wait for it.
	const faux = createFauxCore({ tokenSize: { min: 64, max: 64 }, tokensPerSecond: 200 });
	faux.setResponses([
		fauxAssistantMessage(JSON.stringify({ t: TRANSLATIONS })),
		fauxAssistantMessage(JSON.stringify(QUESTIONS)),
	]);
	const engine = { model: faux.getModel(), streamFn: faux.streamSimple };
	const id = "BGBGBGBGBG1";
	const out = await watch.prepareVideoInBackground(`https://youtu.be/${id}`, {
		engine,
		model: "faux:watch",
		captions,
		pollMs: 5,
	});
	assert.deepEqual(out, { background: true, id });
	assert.equal(videoStore.get(id), null, "not kept yet when the answer comes");
	for (let i = 0; i < 400 && !["done", "error"].includes(watch.prepareStage(id)?.stage ?? ""); i++)
		await new Promise((r) => setTimeout(r, 25));
	assert.equal(watch.prepareStage(id)?.error, undefined);
	assert.equal(videoStore.get(id)?.title, "Bratislava za jeden deň");

	const kept = await watch.prepareVideoInBackground(`https://youtu.be/${id}`, { engine: fauxEngine([]), captions });
	assert.ok("segments" in kept, "a kept video comes back whole");

	const noCaptions = async () => {
		throw new Error("The captions are empty.");
	};
	await assert.rejects(
		watch.prepareVideoInBackground("https://youtu.be/BGBGBGBGBG2", { engine: fauxEngine([]), captions: noCaptions }),
		/captions are empty/,
		"a captions error is the answer, not a silent task",
	);
});

test("a video with only Czech captions is prepared, kept as Czech, and the translator is told it is Czech", async () => {
	const faux = createFauxCore({ tokenSize: { min: 64, max: 64 } });
	faux.setResponses([
		fauxAssistantMessage(JSON.stringify({ t: TRANSLATIONS })),
		fauxAssistantMessage(JSON.stringify({ t: lines.map(() => "Ahoj") })),
		fauxAssistantMessage(JSON.stringify(QUESTIONS)),
	]);
	const sent: string[] = [];
	const streamFn: typeof faux.streamSimple = (...args) => {
		sent.push(JSON.stringify(args[1]));
		return faux.streamSimple(...args);
	};
	const v = await watch.prepareVideo("https://youtu.be/CZCZCZCZCZC", {
		engine: { model: faux.getModel(), streamFn },
		model: "faux:watch",
		captions: czechCaptions,
		now: new Date("2026-11-03T10:00:00Z"),
	});
	assert.equal(v.lang, "sk", "the video belongs to the Slovak profile");
	assert.equal(v.source.trackLang, "cs");
	assert.equal(v.segments.length, lines.length);
	assert.ok(
		sent[0]!.includes("These subtitles are in Czech, not Slovak"),
		"the first call says the subtitles are Czech",
	);
	assert.ok(
		sent[1]!.includes("Rewrite these") && sent[1]!.includes("These subtitles are in Czech"),
		"the second call asks for a Slovak rendering",
	);
	assert.equal(v.segments[0]!.sk, lines[0]!.sk, "the lines shown stay as captioned");
	assert.equal(v.coverageEstimated, true);
	assert.equal(
		v.wordCount,
		lines.length,
		"the share is measured on the rendering (one word a line here), not on the Czech text",
	);
	const entry = videoStore.list().find((e) => e.id === v.id)!;
	assert.deepEqual(
		{ lang: entry.lang, trackLang: entry.trackLang, estimated: entry.estimated },
		{ lang: "sk", trackLang: "cs", estimated: true },
	);
	assert.equal(core.coverageKind(entry), "estimated");
	assert.equal(
		core.coverageKind({ lang: "sk", trackLang: "cs" }),
		"none",
		"Czech kept before the rendering existed has no share until it is regenerated",
	);
	assert.equal(core.coverageKind({ lang: "sk", trackLang: "sk" }), "exact");
	assert.equal(
		core.coverageKind({}),
		"exact",
		"an old line with no caption language is not foreign until it is filled in",
	);
});

test("when the Slovak rendering cannot be had, Czech captions keep no share instead of a low guess", async () => {
	const faux = createFauxCore({ tokenSize: { min: 64, max: 64 } });
	faux.setResponses([
		fauxAssistantMessage(JSON.stringify({ t: TRANSLATIONS })),
		fauxAssistantMessage(JSON.stringify(QUESTIONS)),
	]);
	const streamFn: typeof faux.streamSimple = (...args) => {
		if (JSON.stringify(args[1]).includes("Rewrite these")) throw new Error("boom");
		return faux.streamSimple(...args);
	};
	const v = await watch.prepareVideo("https://youtu.be/CZNORENDER1", {
		engine: { model: faux.getModel(), streamFn },
		model: "faux:watch",
		captions: czechCaptions,
		now: new Date("2026-11-05T10:00:00Z"),
	});
	assert.equal(v.coverageEstimated, undefined);
	assert.equal(
		core.coverageKind({ lang: v.lang, trackLang: v.source.trackLang, estimated: v.coverageEstimated }),
		"none",
	);
	assert.equal(v.segments.length, lines.length, "the video is still prepared");
});

test("an index line written before the caption language was kept gets it from the record, once", () => {
	const v = videoStore.get("CZCZCZCZCZC")!;
	const index = path.join(PATHS.media, "index.jsonl");
	const stripped = videoStore.list().map(({ lang: _l, trackLang: _t, ...old }) => old);
	fs.writeFileSync(index, `${stripped.map((e) => JSON.stringify(e)).join("\n")}\n`);
	assert.equal(videoStore.list().find((e) => e.id === v.id)!.trackLang, "cs");
	assert.match(fs.readFileSync(index, "utf-8"), /"trackLang":"cs"/, "written back, so the record is not read again");
});

test("the sentence step: a model verdict is kept and reused, XP once per accepted word, the program refuses without a model, a Czech video has no step", async () => {
	const v = videoStore.get("dQw4w9WgXcQ")!;
	const target = v.segments
		.flatMap((s) => s.tokens)
		.find((t) => t.word && t.lemma && sentences.usesLemma([t.text], t.lemma));
	assert.ok(target, "the fixture has a word whose form the stem finds");
	const lemma = target.lemma!;
	const sentence = `Mám ${target.text}.`;
	const faux = createFauxCore({ tokenSize: { min: 64, max: 64 } });
	faux.setResponses([
		fauxAssistantMessage(JSON.stringify({ ok: true, corrected: sentence, why: "Correct." })),
		fauxAssistantMessage(JSON.stringify({ ok: true, corrected: "x", why: "Fine." })),
	]);
	let calls = 0;
	const streamFn: typeof faux.streamSimple = (...args) => {
		calls++;
		return faux.streamSimple(...args);
	};
	const engine = { model: faux.getModel(), streamFn };
	const xpBefore = progressStore.read().xp;
	const first = await watch.checkSentence(
		{ videoId: v.id, lemma, sentence },
		{ engine, model: "faux:sentence", now: new Date("2026-11-03T12:00:00Z") },
	);
	assert.equal(first.ok, true);
	assert.equal(first.cached, false);
	assert.equal(first.xp, sentences.SENTENCE_XP);
	assert.equal(progressStore.read().xp, xpBefore + sentences.SENTENCE_XP);
	assert.equal(calls, 1);
	const again = await watch.checkSentence({ videoId: v.id, lemma, sentence }, { engine });
	assert.equal(again.cached, true, "the same sentence is answered from the kept verdict");
	assert.equal(again.xp, 0);
	assert.equal(calls, 1, "no second model call for the same sentence");
	const other = await watch.checkSentence({ videoId: v.id, lemma, sentence: `${sentence} Ďakujem.` }, { engine });
	assert.equal(other.ok, true);
	assert.equal(other.xp, 0, "a word is worth XP once per video");
	assert.equal(calls, 2);
	const short = await watch.checkSentence({ videoId: v.id, lemma, sentence: lemma }, { engine });
	assert.equal(short.ok, false);
	assert.equal(short.cached, false);
	assert.equal(calls, 2, "a sentence the program refuses never reaches the model");
	await assert.rejects(
		watch.checkSentence({ videoId: "CZCZCZCZCZC", lemma, sentence }, { engine }),
		/not in the language you learn/,
	);
	assert.ok(
		videoStore.sentences().filter((s) => s.videoId === v.id && s.lemma === lemma).length >= 2,
		"the verdicts are kept on disk",
	);
});

test("a translation the model miscounts twice is split in halves, each half asked on its own", async () => {
	const half = Math.ceil(TRANSLATIONS.length / 2);
	const engine = fauxEngine([
		fauxAssistantMessage(JSON.stringify({ t: TRANSLATIONS.slice(1) })),
		fauxAssistantMessage(JSON.stringify({ t: TRANSLATIONS.slice(1) })),
		fauxAssistantMessage(JSON.stringify({ t: TRANSLATIONS.slice(0, half) })),
		fauxAssistantMessage(JSON.stringify({ t: TRANSLATIONS.slice(half) })),
		fauxAssistantMessage(JSON.stringify(QUESTIONS)),
	]);
	const v = await watch.prepareVideo("https://youtu.be/BBBBBBBBBBB", {
		engine,
		model: "faux:watch",
		captions,
		now: new Date("2026-10-28T13:00:00Z"),
	});
	assert.deepEqual(
		v.segments.map((s) => s.en),
		TRANSLATIONS,
	);
	assert.equal(v.usage.steps.length, 5, "two asks for the whole, one each for the halves, one for the questions");
});

test("a kept video is prepared again when forced, and removing it leaves its watchings", async () => {
	const url = "https://youtu.be/DDDDDDDDDDD";
	const engine = fauxEngine([
		fauxAssistantMessage(JSON.stringify({ t: TRANSLATIONS })),
		fauxAssistantMessage(JSON.stringify(QUESTIONS)),
	]);
	const first = await watch.prepareVideo(url, {
		engine,
		model: "faux:watch",
		captions,
		now: new Date("2026-11-04T09:00:00Z"),
	});
	const redo = fauxEngine([
		fauxAssistantMessage(JSON.stringify({ t: TRANSLATIONS.map((t) => `${t} (again)`) })),
		fauxAssistantMessage(JSON.stringify(QUESTIONS)),
	]);
	const again = await watch.prepareVideo(url, {
		engine: redo,
		model: "faux:watch",
		captions,
		force: true,
		now: new Date("2026-11-04T09:30:00Z"),
	});
	assert.equal(
		again.segments[0]!.en,
		`${TRANSLATIONS[0]} (again)`,
		"forcing asks the model again instead of reusing the kept video",
	);
	assert.equal(videoStore.list().filter((e) => e.id === first.id).length, 1, "one index line per video");
	videoStore.putCaptions(first.id, "sk", "json", "{}");
	videoStore.appendWatch({ id: "w-keep", videoId: first.id } as never);
	assert.equal(videoStore.remove(first.id), true);
	assert.equal(videoStore.get(first.id), null);
	assert.equal(
		videoStore.list().some((e) => e.id === first.id),
		false,
	);
	assert.equal(videoStore.captions(first.id, "sk"), null);
	assert.ok(
		videoStore.watches().some((w) => w.videoId === first.id),
		"the watchings stay",
	);
	assert.equal(videoStore.remove(first.id), false, "a second removal finds nothing");
	assert.throws(() => videoStore.remove("not an id"));
});

test("a translation chunk is asked with the lines on both sides as context", async () => {
	const many = Array.from({ length: 43 }, (_, i) => `riadok${i + 1}`);
	const base = createFauxCore({ tokenSize: { min: 64, max: 64 } });
	const asks: string[] = [];
	const streamFn: typeof base.streamSimple = (...args) => {
		const asked = JSON.stringify(args[1]);
		asks.push(asked);
		const [, from, to] = asked.match(/Lines (\d+)–(\d+) of/)!;
		const one = createFauxCore({ tokenSize: { min: 64, max: 64 } });
		one.setResponses([
			fauxAssistantMessage(
				JSON.stringify({
					t: Array.from({ length: Number(to) - Number(from) + 1 }, (_, i) => `line ${Number(from) + i}`),
				}),
			),
		]);
		return one.streamSimple(...args);
	};
	const out = await watchTranslate.translateLines(
		{ model: base.getModel(), streamFn },
		many,
		{ model: "faux:watch", steps: [] },
		"Test",
	);
	assert.equal(out.length, 43);
	assert.equal(asks.length, 2);
	assert.match(asks[0]!, /lines just after[\s\S]*riadok41[\s\S]*riadok43/);
	assert.doesNotMatch(asks[0]!, /lines just before/);
	assert.match(asks[1]!, /lines just before[\s\S]*riadok38[\s\S]*riadok40/);
	assert.doesNotMatch(asks[1]!, /lines just after/);
});

test("the lines are translated into the language asked for", async () => {
	const base = createFauxCore({ tokenSize: { min: 64, max: 64 } });
	const asks: string[] = [];
	const streamFn: typeof base.streamSimple = (...args) => {
		asks.push(JSON.stringify(args[1]));
		const one = createFauxCore({ tokenSize: { min: 64, max: 64 } });
		one.setResponses([fauxAssistantMessage(JSON.stringify({ t: ["Ahoj", "Dobre"] }))]);
		return one.streamSimple(...args);
	};
	const out = await watchTranslate.translateLines(
		{ model: base.getModel(), streamFn },
		["Tere", "Hea"],
		{ model: "faux:watch", steps: [] },
		"Test",
		undefined,
		"sk",
	);
	assert.deepEqual(out, ["Ahoj", "Dobre"]);
	assert.match(asks[0]!, /into natural Slovak/);
	assert.match(asks[0]!, /Translate these 2 lines into Slovak/);
	assert.doesNotMatch(asks[0]!, /English/);
});

test("a line the model never translates stays in the video with no English, and is counted", async () => {
	const bad = 2;
	const missing = lines[bad]!.sk;
	const base = createFauxCore({ tokenSize: { min: 64, max: 64 } });
	const streamFn: typeof base.streamSimple = (...args) => {
		const asked = JSON.stringify(args[1]);
		const one = createFauxCore({ tokenSize: { min: 64, max: 64 } });
		if (!asked.includes("exactly one English string")) {
			one.setResponses([fauxAssistantMessage(JSON.stringify(QUESTIONS))]);
			return one.streamSimple(...args);
		}
		const [, from, to] = asked.match(/Lines (\d+)–(\d+) of/)!;
		const out: string[] = [];
		for (let i = Number(from); i <= Number(to); i++) if (lines[i - 1]!.sk !== missing) out.push(TRANSLATIONS[i - 1]!);
		one.setResponses([fauxAssistantMessage(JSON.stringify({ t: out }))]);
		return one.streamSimple(...args);
	};
	const v = await watch.prepareVideo("https://youtu.be/CCCCCCCCCCC", {
		engine: { model: base.getModel(), streamFn },
		model: "faux:watch",
		captions,
		now: new Date("2026-10-28T14:00:00Z"),
	});
	assert.equal(v.segments.length, lines.length);
	assert.equal(v.segments[bad]!.sk, missing);
	assert.equal(v.segments[bad]!.en, "", "the line keeps its Slovak and has no English");
	assert.deepEqual(
		v.segments.filter((_, i) => i !== bad).map((s) => s.en),
		TRANSLATIONS.filter((_, i) => i !== bad),
	);
	assert.equal(v.untranslated, 1);
});

test("a model that fails keeps the video for later, with no English or questions, and the notice says why", async () => {
	const { listTasks, resetTasks } = await import("../src/server/tasks.ts");
	resetTasks();
	const base = createFauxCore({ tokenSize: { min: 64, max: 64 } });
	const streamFn: typeof base.streamSimple = () => {
		throw new Error(
			'400 {"type":"error","error":{"type":"invalid_request_error","message":"You have reached your specified API usage limits."}}',
		);
	};
	const v = await watch.prepareVideo("https://youtu.be/HHHHHHHHHHH", {
		engine: { model: base.getModel(), streamFn },
		model: "faux:watch",
		captions,
		now: new Date("2026-11-17T10:00:00Z"),
	});
	assert.equal(v.translatedBy, "none");
	assert.equal(v.untranslated, lines.length);
	assert.deepEqual(v.questions, []);
	assert.deepEqual(
		v.segments.map((s) => s.sk),
		lines.map((l) => l.sk),
	);
	assert.ok(videoStore.get("HHHHHHHHHHH"), "the video is on the shelf");
	const task = listTasks().find((t) => t.id === "video:HHHHHHHHHHH")!;
	assert.equal(task.status, "done");
	assert.match(
		task.note ?? "",
		/Kept for later, without a translation or questions\. The faux API key is out of credit, so watch could not run\./,
	);
	assert.match(task.note ?? "", /choose Translate/);
	assert.match(videoStore.get("HHHHHHHHHHH")?.translationError ?? "", /out of credit, .*usage limits/);

	const translated = await watch.translateVideo("HHHHHHHHHHH", {
		engine: fauxEngine([
			fauxAssistantMessage(JSON.stringify({ t: TRANSLATIONS })),
			fauxAssistantMessage(JSON.stringify(QUESTIONS)),
		]),
		model: "faux:watch",
	});
	assert.equal(translated.translatedBy, "model", "Translate fills in the lines without fetching captions again");
	assert.deepEqual(
		translated.segments.map((s) => s.en),
		TRANSLATIONS,
	);
	assert.equal(translated.untranslated, undefined);
	assert.equal(translated.translationError, undefined, "the old failure is cleared");
	assert.equal(translated.questions.length, QUESTION_PLAN[translated.level].count);

	const good = await watch.prepareVideo("https://youtu.be/HHHHHHHHHHH", {
		engine: fauxEngine([
			fauxAssistantMessage(JSON.stringify({ t: TRANSLATIONS })),
			fauxAssistantMessage(JSON.stringify(QUESTIONS)),
		]),
		model: "faux:watch",
		captions,
		force: true,
	});
	assert.equal(good.translatedBy, "model");
	await assert.rejects(
		watch.prepareVideo("https://youtu.be/HHHHHHHHHHH", {
			engine: { model: base.getModel(), streamFn },
			model: "faux:watch",
			captions,
			force: true,
		}),
		/usage limits/,
	);
	assert.equal(
		videoStore.get("HHHHHHHHHHH")?.translatedBy,
		"model",
		"a Regenerate that fails keeps the English it had",
	);
	videoStore.remove(v.id);
});

test("a stopped preparation keeps nothing on disk", async () => {
	const { listTasks, resetTasks, abortTask } = await import("../src/server/tasks.ts");
	resetTasks();
	const stopped = watch.prepareVideo("https://youtu.be/GGGGGGGGGGG", {
		engine: fauxEngine([]),
		model: "faux:watch",
		captions: async (id) => {
			assert.equal(abortTask(`video:${id}`), true);
			return captions(id);
		},
	});
	await assert.rejects(stopped);
	assert.equal(listTasks().find((task) => task.id === "video:GGGGGGGGGGG")!.error, "Stopped.");
	assert.equal(videoStore.get("GGGGGGGGGGG"), null, "a stopped preparation keeps nothing");
});

test("a prepared track becomes one Read episode: its lines, questions and words, once", async () => {
	const engine = fauxEngine([
		fauxAssistantMessage(JSON.stringify({ t: TRANSLATIONS })),
		fauxAssistantMessage(JSON.stringify(QUESTIONS)),
	]);
	const v = await watch.prepareVideo("https://open.spotify.com/track/0rgXffrQ2Fj9kCDotdURKQ", {
		engine,
		model: "faux:watch",
		captions,
		now: new Date("2026-11-10T10:00:00Z"),
	});
	const story = watch.importVideoToRead(v.id, new Date("2026-11-10T10:05:00Z"));
	assert.equal(story.id, "watch-sp-0rgxffrq2fj9kcdotdurkq");
	assert.equal(story.lang, v.lang);
	assert.equal(story.theme, "spotify");
	assert.equal(story.sentences.length, v.segments.length);
	assert.equal(story.questions.length, v.questions.length);
	assert.equal(story.newWords.length, v.preTeach.length);
	assert.equal(storyStore.get(story.id)?.title, v.title);
	assert.equal(
		watch.importVideoToRead(v.id, new Date("2026-11-11T10:00:00Z")).createdAt,
		story.createdAt,
		"asking again returns the episode already made",
	);
	assert.throws(() => watch.importVideoToRead("sp_AAAAAAAAAAAAAAAAAAAAAA"), /unknown video/);
	videoStore.remove(v.id);
});

test("TikTok @handle preservation: prefers a valid handle over a spaced display name and keeps the pasted handle", () => {
	assert.equal(
		watchTranscribe.resolveTikTokChannelHandle("Bratislava Daily", "Bratislava Daily", "@bratislava_daily"),
		"@bratislava_daily",
	);
	assert.equal(watchTranscribe.resolveTikTokChannelHandle("zer0.day1", "Zero Day", undefined), "@zer0.day1");
	assert.equal(watchTranscribe.resolveTikTokChannelHandle(undefined, "@slovak.clips", undefined), "@slovak.clips");
	const tiktokId = "tt_7412345678901234567";
	const pasted = `https://www.tiktok.com/@bratislava_daily/video/${tiktokId.slice(3)}?is_from_webapp=1`;
	const handle = watchTranscribe.resolveTikTokChannelHandle("Bratislava Daily", undefined, core.tikTokHandleIn(pasted));
	assert.equal(handle, "@bratislava_daily");
	assert.equal(core.videoUrl(tiktokId, handle), `https://www.tiktok.com/@bratislava_daily/video/${tiktokId.slice(3)}`);
});

test("caption parsing and segmentation: abbreviations, inline mid-word tags, hyphenation, sound tags, rolling overlaps, and speaker turns", () => {
	const vtt = [
		"WEBVTT",
		"",
		"00:00:00.000 --> 00:00:03.000",
		"[music playing softly in the background] Ahojte,<00:00:00.500><c> Brati</c><00:00:00.800><c>slava</c> má veľa miest, napr. hrad.",
		"",
		"00:00:02.900 --> 00:00:06.000",
		"má veľa miest napr. hrad Otvorili ho 15. mája, t. j. v pondelok (smiech).",
		"",
		"00:00:06.100 --> 00:00:06.200",
		"...",
		"",
		"00:00:06.300 --> 00:00:10.000",
		"<v Moderátor>Ideme do kavia-",
		"rne dnes</v>",
		"",
		"00:00:10.100 --> 00:00:13.000",
		"<v Hosť>Jasné, môžeme ísť hneď teraz.</v>",
	].join("\n");
	const segments = core.segmentCues(core.parseVtt(vtt));
	const joined = segments.map((segment) => segment.sk).join(" | ");
	assert.match(joined, /Bratislava/, "inline <c> tag does not split a word");
	assert.match(joined, /kaviarne/, "soft line-break hyphenation rejoins cleanly");
	assert.doesNotMatch(joined, /music|smiech|\.\.\./i, "sound tags and pure-punctuation cues are dropped");
	assert.ok(
		segments.every((segment) => !/\b(?:napr|15|t|j)\.$/.test(segment.sk)),
		`abbreviations never terminate a line: ${JSON.stringify(segments.map((segment) => segment.sk))}`,
	);
	const hostLine = segments.find((segment) => segment.sk.includes("Jasné,"));
	assert.ok(hostLine && !hostLine.sk.includes("dnes"), "WebVTT <v> speaker change forces a line cut");
	assert.equal(joined.match(/miest/gi)?.length, 1, "rolling overlap with punctuation differences is stripped once");

	const dialogue = [
		"WEBVTT",
		"",
		"00:00:00.000 --> 00:00:04.000",
		"— Привет, как дела в г. Москва",
		"— Хорошо, гуляю по ул. Арбат.",
	].join("\n");
	const dialogueLines = core.segmentCues(core.parseVtt(dialogue));
	assert.deepEqual(
		dialogueLines.map((line) => line.sk),
		["Привет, как дела в г. Москва", "Хорошо, гуляю по ул. Арбат."],
	);

	const trailingTurnJson3 = JSON.stringify({
		events: [
			{ tStartMs: 0, dDurationMs: 2000, segs: [{ utf8: "Ideš so mnou >>" }] },
			{ tStartMs: 2000, dDurationMs: 2000, segs: [{ utf8: "Áno, idem hneď." }] },
		],
	});
	assert.deepEqual(
		core.segmentCues(core.parseJson3(trailingTurnJson3)).map((line) => line.sk),
		["Ideš so mnou", "Áno, idem hneď."],
	);

	const diarizedCues = watchTranscribe.groupWordsIntoCues([
		{ text: "Ahoj", start: 0, end: 0.4, type: "word", speaker_id: "speaker_0" },
		{ text: " ", start: 0.4, end: 0.45, type: "spacing", speaker_id: "speaker_0" },
		{ text: "svet", start: 0.45, end: 0.9, type: "word", speaker_id: "speaker_0" },
		{ text: " ", start: 0.9, end: 1.0, type: "spacing", speaker_id: "speaker_1" },
		{ text: "Nazdar", start: 1.0, end: 1.5, type: "word", speaker_id: "speaker_1" },
	]);
	assert.equal(diarizedCues.length, 2);
	assert.deepEqual(diarizedCues[0]!.at, [0, 0.45]);
	assert.deepEqual(diarizedCues[1]!.turns, [0]);
});

test("preview translation error names provider and model when translation fails with auth error", async () => {
	const base = createFauxCore({ tokenSize: { min: 64, max: 64 } });
	const streamFn: typeof base.streamSimple = () => {
		throw new Error('401 {"error":{"type":"authentication_error","message":"Invalid API key"}}');
	};
	const video = await watch.prepareVideo("https://youtu.be/AUTHFAIL001", {
		engine: { model: base.getModel(), streamFn },
		model: "openai:gpt-5.4-mini",
		captions,
		now: new Date("2026-12-01T10:00:00Z"),
	});
	assert.equal(video.translatedBy, "none");
	assert.match(video.translationError ?? "", /OpenAI/);
	assert.match(video.translationError ?? "", /gpt-5\.4-mini|401/);
	videoStore.remove(video.id);
});

test("measurePlainLines matches glossSegments coverage and unknown counts exactly", async () => {
	const { loadLexicon } = await import("../src/agent/lexicon.ts");
	const { knownWords } = await import("../src/server/reading.ts");
	const lexicon = loadLexicon();
	const known = knownWords(lexicon);
	const sampleLines = [
		{ start: 0, end: 3, sk: "Ahoj, dnes ideme na trh v Bratislave." },
		{ start: 3, end: 6, sk: "Ráno je tu čerstvý chlieb a káva v kaviarničkách." },
		{ start: 6, end: 9, sk: "Zuzana býva v Petržalke a má 3 knihy." },
	];
	const glossed = watchGloss.glossSegments(sampleLines, [], lexicon, known);
	const fromSegments = watchGloss.measureSegmentStats(glossed);
	const fromPlain = watchGloss.measurePlainLines(
		sampleLines.map((line) => line.sk),
		lexicon,
		known,
	);
	assert.deepEqual(fromPlain, fromSegments);
	assert.equal(fromPlain.coverage, Math.round(core.videoCoverage(glossed) * 1000) / 1000);
	assert.equal(fromPlain.expected, Math.round(core.videoExpected(glossed) * 1000) / 1000);
});
