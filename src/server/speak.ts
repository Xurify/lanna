import { sttEngine, sttScript, type SttEngine } from "./stt-engine.ts";
export { sttEngine } from "./stt-engine.ts";
import { aiStatus } from "./ai-status.ts";
import type { VoiceFeature } from "../core/voice-usage.ts";
import { recordVoiceUsage, wavSeconds } from "./voice-usage.ts";
import { createFauxCore, fauxAssistantMessage } from "@earendil-works/pi-ai";
import fs from "node:fs";
import { learnerProfileSegment } from "../agent/learner-profile.ts";
import { loadLexicon, type Lexicon } from "../agent/lexicon.ts";
import type { PiEngine } from "../agent/models.ts";
import { runSubagent } from "../agent/subagents/pi-run.ts";
import { allChapters, curriculumState } from "../core/curriculum.ts";
import type { LanguageInfo } from "../core/language.ts";
import { activeLanguage } from "./active-language.ts";
import { purposeScenes } from "../core/onboarding.ts";
import { scriptFor } from "../core/speak-script.ts";
import type { PronEngine, PronScore } from "../core/pronounce.ts";
import type { StoryUsage } from "../core/reading.ts";
import { addMinutes, sessionMs } from "../core/active-time.ts";
import { recordSpokenSlip, spokenSlip, type FirstTryCell } from "../core/first-try.ts";
import type { FormSlip } from "../core/form-slip.ts";
import { atlasCellOf } from "../core/grammar.ts";
import type { UnitId } from "../core/lesson.ts";
import { dayKey } from "../core/review.ts";
import {
	briefParts,
	parseSummary,
	parseTutorReply,
	SPEAK_SCENES,
	SPEAK_TURNS,
	speakCounts,
	speakId,
	speakScene,
	sceneIn,
	speakXp,
	type SpeakCorrection,
	type SpeakIndexEntry,
	type SpeakScene,
	type SpeakSceneEntry,
	type SpeakSession,
	type SpeakTurn,
	type TutorReply,
} from "../core/speak.ts";
import { appendLessonLog, ensureReadmes } from "../store/corpus.ts";
import { defaultGoal, progressStore } from "../store/progress.ts";
import { speakStore } from "../store/speak.ts";
import { keyValue, redactSecrets } from "./keys.ts";
import { progressSummary, type ProgressSummary } from "./lesson.ts";
import { pronounceEngine, pronunciationReport, type PronReport } from "./pronounce.ts";
import { resolveWord } from "./reading.ts";
import { storyEngine } from "./story-engine-sync.ts";
import { enqueueWords } from "./review.ts";
import { loadWorld } from "./world.ts";
import { usageStep } from "./usage-step.ts";

const code = () => activeLanguage().code;
const tag = () => activeLanguage().tag;

type PromptLang = Pick<LanguageInfo, "english" | "promptExamples">;

function speakSystem(lang: PromptLang = activeLanguage()): string {
	const name = lang.english;
	const x = lang.promptExamples ?? {};
	return `You play one role in a short spoken scene with a learner of ${name} inside a language app. The learner SAYS each line into a microphone (speech-to-text turns it into the text you see; small transcription slips in diacritics or word boundaries are not the learner's fault), and your reply is read out loud to them. You answer with ONE JSON object and nothing else: no prose, no code fences.

Reply shape, every turn:
{"sk": "<your line in ${name}, 1–2 short sentences at the learner's level>", "en": "<its meaning in the explanation language>", "prompt": null | {"yours": "<the learner's words with the slip, quoted>", "hint": "<a ${name} hint in brackets that names the trigger and starts the right form without giving it${x.repairHints ? `, e.g. ${x.repairHints}` : ""}>", "kind": "case" | "verb" | "aspect"}, "repaired": true | false, "end": true | false}

The rules:
- Stay in the scene and in character. ${name} only in "sk". One exchange at a time; end your line so the learner has something to say next (a question, an offer, a choice).
- Keep the scene moving: meaning first. Never explain grammar mid-scene.
- Prompts, not recasts. When the learner's last line has a slip in a CASE ending, a VERB ending or ASPECT, give ONE prompt: the exact words of theirs in "yours", a ${name} hint in "hint" that makes them repair it themselves (the trigger word plus the opening of the form and ${x.tryAgain ? `"${x.tryAgain}"` : `"try again" in ${name}`}), and the kind. At most one prompt a turn; pick the most useful slip. Everything else (word choice, word order, spelling, a missing diacritic, transcription noise) you let go or use correctly in your own line without comment.
- When the turn before yours carried a prompt and the learner's new line repairs it (or says it right in other words), set "repaired": true and carry on warmly. If they did not repair it, do not prompt the same thing again; move on.
- The learner's level sets your language: short, common words, no idioms a learner would not know. If the profile says explain in a language, "en" is in that language; otherwise English.
- After the learner's ${SPEAK_TURNS}th line, or sooner when the scene reaches its natural end, say a closing line (a goodbye, a thank-you) and set "end": true. Never end before the learner has said at least 3 lines.`;
}

function speakSummarySystem(name: string = activeLanguage().english): string {
	return `You are a ${name} tutor summing up a short spoken scene a learner just did. You answer with ONE JSON object and nothing else: no prose, no code fences.

{"corrections": [{"yours": "<the learner's words>", "right": "<the right ${name}>", "rule": "<the rule in at most twelve words, in the explanation language>", "kind": "case" | "verb" | "aspect" | "word" | "order" | "spelling" | "other", "lemma": "<dictionary form of the word the slip was on>"}], "keep": ["<a useful ${name} phrase from the scene>", "<another>"], "note": "<one encouraging sentence in the explanation language about what went well>"}

- At most THREE corrections, the most useful first: case, verb and aspect slips before word choice; never a diacritic alone, never transcription noise.
- "right" is the learner's own line put right, not a different sentence.
- Exactly two phrases in "keep": things the tutor or the learner said that are worth remembering as chunks.
- If the learner made no real slips, "corrections" is [] and the note says so.`;
}

function transcript(s: SpeakSession): string {
	return s.turns
		.map((t) => {
			if (t.role === "learner") return `Learner: ${t.text}`;
			const p = t.prompt ? ` [prompt on "${t.prompt.yours}": ${t.prompt.hint}]` : "";
			return `You: ${t.text}${p}`;
		})
		.join("\n");
}

function sceneBrief(scene: SpeakScene, s: SpeakSession): string {
	const profile = learnerProfileSegment();
	return [
		(() => {
			const { role, situation } = briefParts(scene.brief);
			return `The scene: you are ${role}${situation ? `; ${situation}` : ""}.`;
		})(),
		`The learner's task: ${scene.task}`,
		`Level: ${s.level}. Chapter on the map: ${allChapters().find((c) => c.id === s.chapter)?.title ?? s.chapter}.`,
		profile ? `\n${profile}` : "",
	]
		.filter(Boolean)
		.join("\n");
}

interface SpeakOptions {
	engine?: PiEngine;
	model?: string;
	now?: Date;
}

let scripted: { file: string; engine: PiEngine; model: string } | null = null;
function scriptedEngine(): { engine: PiEngine; model: string } | null {
	const file = process.env.LANNA_SPEAK_SCRIPT;
	if (!file || process.env.NODE_ENV === "production") return null;
	if (scripted?.file === file) return scripted;
	try {
		const replies = JSON.parse(fs.readFileSync(file, "utf-8")) as unknown[];
		if (!Array.isArray(replies) || replies.length === 0) return null;
		const faux = createFauxCore({ tokenSize: { min: 32, max: 32 } });
		let i = 0;
		const next = () => replies[Math.min(i++, replies.length - 1)]!;
		faux.setResponses([]);
		const engine: PiEngine = {
			model: faux.getModel(),
			streamFn: (model, context, options) => {
				const last = context.messages[context.messages.length - 1];
				const text =
					last && typeof last.content === "string"
						? last.content
						: Array.isArray(last?.content)
							? last.content.map((c) => ("text" in c ? c.text : "")).join("")
							: "";
				if (/Open the scene with your first line/.test(text)) i = 0;
				faux.setResponses([fauxAssistantMessage(JSON.stringify(next()))]);
				return faux.streamSimple(model, context, options);
			},
		};
		scripted = { file, engine, model: "faux:script" };
		return scripted;
	} catch {
		return null;
	}
}

function resolveEngine(opts: SpeakOptions): { engine: PiEngine; model: string } {
	if (opts.engine) return { engine: opts.engine, model: opts.model ?? "faux:test" };
	const scripted = scriptedEngine();
	if (scripted) return scripted;
	const real = storyEngine();
	if (!real) throw new Error("No model is configured. Pick one in Settings → AI models.");
	return real;
}

async function ask(engine: PiEngine, systemPrompt: string, prompt: string, usage: StoryUsage): Promise<string> {
	const { text } = await runSubagent([], {
		role: "researcher",
		engine,
		systemPrompt,
		prompt,
		maxTurns: 1,
		onUsage: (u) => usage.steps.push(usageStep(u)),
	});
	return text;
}

export const STT_MAX_BYTES = 12 * 1024 * 1024;

// ElevenLabs Scribe takes ISO 639-3 language_code values.
const ISO3: Record<string, string> = {
	en: "eng",
	sk: "slk",
	ru: "rus",
	et: "est",
	cs: "ces",
	pl: "pol",
	uk: "ukr",
	de: "deu",
	fr: "fra",
	es: "spa",
	it: "ita",
	pt: "por",
	nl: "nld",
	sv: "swe",
	no: "nor",
	da: "dan",
	fi: "fin",
	hu: "hun",
	ro: "ron",
	bg: "bul",
	hr: "hrv",
	sr: "srp",
	sl: "slv",
	lt: "lit",
	lv: "lav",
	el: "ell",
	tr: "tur",
	ja: "jpn",
	ko: "kor",
	zh: "zho",
	ar: "ara",
	hi: "hin",
};

export async function transcribe(
	audio: Uint8Array,
	lang: string = code(),
	feature: Extract<VoiceFeature, "speech" | "pronounce" | "dictation"> = "speech",
	preferredEngine?: SttEngine | "auto",
): Promise<{ text: string; engine: SttEngine }> {
	const engine = sttEngine(preferredEngine);
	if (!engine)
		throw new Error(
			preferredEngine && preferredEngine !== "auto"
				? `No API key for ${preferredEngine} speech-to-text — add it in Settings → API keys or switch engine in Settings → Sound.`
				: "No speech-to-text key: add an ElevenLabs, Groq, or Deepgram key in Settings → API keys, or type your line.",
		);
	if (audio.byteLength === 0) return { text: "", engine };
	if (sttScript()) return { text: sttScript()!, engine };
	const autoDetect = lang === "auto";
	if (engine === "groq") {
		const form = new FormData();
		form.set("model", "whisper-large-v3-turbo");
		if (!autoDetect) form.set("language", lang);
		form.set("response_format", "json");
		form.set("file", new Blob([audio as BlobPart], { type: "audio/wav" }), "line.wav");
		const res = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
			method: "POST",
			headers: { Authorization: `Bearer ${keyValue("GROQ_API_KEY")!}` },
			body: form,
		});
		if (!res.ok)
			throw new Error(
				`Groq Whisper speech-to-text failed (${res.status}): ${redactSecrets(await res.text()).slice(0, 200)}`,
			);
		const data = (await res.json()) as { text?: string };
		const text = (data.text ?? "").trim();
		recordVoiceUsage({
			service: "groq-stt",
			feature,
			model: "whisper-large-v3-turbo",
			seconds: wavSeconds(audio),
			topic: text,
		});
		return { text, engine };
	}
	if (engine === "elevenlabs") {
		const form = new FormData();
		form.set("model_id", "scribe_v3");
		if (!autoDetect) form.set("language_code", ISO3[lang] ?? lang);
		form.set("tag_audio_events", "false");
		form.set("diarize", "false");
		form.set("file", new Blob([audio as BlobPart], { type: "audio/wav" }), "line.wav");
		const res = await fetch("https://api.elevenlabs.io/v1/speech-to-text", {
			method: "POST",
			headers: { "xi-api-key": keyValue("ELEVENLABS_API_KEY")! },
			body: form,
		});
		if (!res.ok)
			throw new Error(
				`ElevenLabs speech-to-text failed (${res.status}): ${redactSecrets(await res.text()).slice(0, 200)}`,
			);
		const data = (await res.json()) as { text?: string };
		const text = (data.text ?? "").trim();
		recordVoiceUsage({
			service: "elevenlabs-stt",
			feature,
			model: "scribe_v3",
			seconds: wavSeconds(audio),
			topic: text,
		});
		return { text, engine };
	}
	const query = autoDetect ? "detect_language=true" : `language=${encodeURIComponent(lang)}`;
	const url = `https://api.deepgram.com/v1/listen?model=nova-3&${query}&smart_format=true&punctuate=true`;
	const res = await fetch(url, {
		method: "POST",
		headers: { Authorization: `Token ${keyValue("DEEPGRAM_API_KEY")!}`, "Content-Type": "audio/wav" },
		body: audio as BodyInit,
	});
	if (!res.ok) throw new Error(`Deepgram failed (${res.status}): ${redactSecrets(await res.text()).slice(0, 200)}`);
	const data = (await res.json()) as {
		metadata?: { duration?: number };
		results?: { channels?: Array<{ alternatives?: Array<{ transcript?: string }> }> };
	};
	const text = (data.results?.channels?.[0]?.alternatives?.[0]?.transcript ?? "").trim();
	recordVoiceUsage({
		service: "deepgram",
		feature,
		model: "nova-3",
		seconds: data.metadata?.duration ?? wavSeconds(audio),
		topic: text,
	});
	return { text, engine };
}

interface SpeakState {
	scenes: SpeakSceneEntry[];
	canSpeak: boolean;
	stt: SttEngine | null;
	pron: PronEngine | null;
	unfinished: { id: string; scene: string; sceneTitle: string; turns: number } | null;
	recent: SpeakIndexEntry[];
}

export function scoredChapterScene() {
	try {
		if (!aiStatus().ready || pronounceEngine() !== "azure") return;
		const { canSpeak, stt, scenes } = speakState();
		if (canSpeak && stt) return scenes.find((scene) => scene.why === "chapter");
	} catch {
		return;
	}
}

export function speakState(): SpeakState {
	const p = progressStore.read();
	const goal = p.goal ?? defaultGoal();
	const state = curriculumState(p.units, goal.level, { startChapter: goal.startChapter });
	const chapterScene = state.chapters.find((c) => c.id === state.current)?.units.find((u) => u.kind === "goal")?.scene;
	const wanted = [...new Set([chapterScene, ...purposeScenes(goal.purposes ?? [])].filter((s): s is string => !!s))];
	const done = speakStore.list();
	const count = (id: string) => done.filter((d) => d.scene === id).length;
	const goalScenes = new Set(purposeScenes(goal.purposes ?? []));
	const lang = activeLanguage().id;
	const scenes = SPEAK_SCENES.map((x) => sceneFor(x.id)!)
		.sort(
			(a, b) =>
				Number(wanted.includes(b.id)) - Number(wanted.includes(a.id)) || wanted.indexOf(a.id) - wanted.indexOf(b.id),
		)
		.map((s) => {
			const last = done.filter((d) => d.scene === s.id).at(-1);
			return {
				...s,
				suggested: wanted.includes(s.id),
				why: s.id === chapterScene ? ("chapter" as const) : goalScenes.has(s.id) ? ("goal" as const) : null,
				done: count(s.id),
				scripted: !!scriptFor(s.id, lang),
				last: last ? { at: last.endedAt ?? last.startedAt, turns: last.turns, corrections: last.corrections } : null,
			};
		});
	const open = speakStore.unfinished()[0];
	return {
		scenes,
		canSpeak: storyEngine() !== null || scriptedEngine() !== null,
		stt: sttEngine(),
		pron: pronounceEngine(),
		unfinished:
			open && open.turns.some((t) => t.role === "learner")
				? { id: open.id, scene: open.scene, sceneTitle: open.sceneTitle, turns: speakCounts(open.turns).learner }
				: null,
		recent: done.slice(-8).reverse(),
	};
}

let inFlight: Promise<unknown> | null = null;

function serial<T>(run: () => Promise<T>): Promise<T> {
	const next = (inFlight ?? Promise.resolve()).then(run, run);
	inFlight = next.catch(() => undefined);
	return next;
}

export function sceneFor(id: string): SpeakScene | undefined {
	const plain = speakScene(id);
	return plain && sceneIn(plain, loadWorld()?.scenes?.[id]);
}

export function speakStart(sceneId: string, opts: SpeakOptions = {}): Promise<SpeakSession> {
	return serial(async () => {
		const scene = sceneFor(sceneId);
		if (!scene) throw new Error(`unknown scene ${sceneId}`);
		const now = opts.now ?? new Date();
		const p = progressStore.read();
		const goal = p.goal ?? defaultGoal();
		const state = curriculumState(p.units, goal.level, { startChapter: goal.startChapter });
		const { engine, model } = resolveEngine(opts);
		const s: SpeakSession = {
			id: speakId(now, scene.id),
			lang: code(),
			scene: scene.id,
			sceneTitle: scene.title,
			level: state.level,
			chapter: state.current,
			startedAt: now.toISOString(),
			turns: [],
			usage: { model, steps: [] },
		};
		const reply = parseTutorReply(
			await ask(engine, speakSystem(), `${sceneBrief(scene, s)}\n\nOpen the scene with your first line.`, s.usage),
		);
		s.turns.push(tutorTurn(reply, now));
		speakStore.put(s);
		ensureReadmes();
		return s;
	});
}

function tutorTurn(reply: TutorReply, now: Date): SpeakTurn {
	return {
		role: "tutor",
		text: reply.sk,
		en: reply.en,
		...(reply.prompt ? { prompt: reply.prompt } : {}),
		...(reply.repaired ? { repaired: true } : {}),
		at: now.toISOString(),
	};
}

interface SpeakTurnInput {
	id: string;
	text: string;
	via: "voice" | "typed";
	ms?: number;
	audio?: { data: Uint8Array };
	pron?: PronScore;
}

interface SpeakTurnOutcome {
	session: SpeakSession;
	reply: SpeakTurn;
	end: boolean;
}

export function speakTurn(input: SpeakTurnInput, opts: SpeakOptions = {}): Promise<SpeakTurnOutcome> {
	return serial(async () => {
		const s = speakStore.get(input.id);
		if (!s) throw new Error(`unknown scene ${input.id}`);
		if (s.endedAt) throw new Error("this scene is over");
		const scene = sceneFor(s.scene)!;
		const now = opts.now ?? new Date();
		const text = input.text.replace(/\s+/g, " ").trim().slice(0, 600);
		if (!text) throw new Error("say something first");
		const n = speakCounts(s.turns).learner + 1;
		const turn: SpeakTurn = {
			role: "learner",
			text,
			via: input.via,
			at: now.toISOString(),
			...(input.ms ? { ms: input.ms } : {}),
			...(input.pron ? { pron: input.pron } : {}),
		};
		if (input.audio && input.audio.data.byteLength > 0) {
			try {
				turn.audio = speakStore.putRecording(s.id, n, input.audio.data);
			} catch (err) {
				console.warn("[speak] could not keep the recording:", err instanceof Error ? err.message : err);
			}
		}
		s.turns.push(turn);
		speakStore.put(s);
		const { engine } = resolveEngine({ ...opts, model: s.usage.model });
		const prompt = [
			sceneBrief(scene, s),
			`\nThe scene so far:\n${transcript(s)}`,
			`\nThe learner has said ${n} line${n === 1 ? "" : "s"}${n >= SPEAK_TURNS ? ` — this was the last one, so close the scene now ("end": true)` : ""}. Answer the last line.`,
		].join("\n");
		let reply: TutorReply;
		try {
			reply = parseTutorReply(await ask(engine, speakSystem(), prompt, s.usage));
		} catch (err) {
			s.turns.pop();
			speakStore.put(s);
			throw err;
		}
		const forced = n >= SPEAK_TURNS;
		const t = tutorTurn(reply, now);
		s.turns.push(t);
		speakStore.put(s);
		return { session: s, reply: t, end: forced || reply.end === true };
	});
}

interface SpeakEndInput {
	id: string;
	ms?: number;
	activeMs?: number;
	tz?: number;
}

interface SpeakOutcome {
	session: SpeakSession;
	xp: number;
	queued: string[];
	summary: ProgressSummary;
	report: PronReport;
}

export function speakEnd(input: SpeakEndInput, opts: SpeakOptions = {}): Promise<SpeakOutcome> {
	return serial(async () => {
		const s = speakStore.get(input.id);
		if (!s) throw new Error(`unknown scene ${input.id}`);
		const now = opts.now ?? new Date();
		if (s.endedAt)
			return {
				session: s,
				xp: s.xp ?? 0,
				queued: s.queued ?? [],
				summary: progressSummary(input.tz, now),
				report: pronunciationReport(),
			};
		const learner = speakCounts(s.turns).learner;
		if (learner === 0) throw new Error("nothing was said");
		const scene = sceneFor(s.scene)!;
		const { engine } = resolveEngine({ ...opts, model: s.usage.model });
		const lexicon = loadLexicon();
		let summary = parseSummary(
			await ask(
				engine,
				speakSummarySystem(),
				`${sceneBrief(scene, s)}\n\nThe scene:\n${transcript(s)}\n\nSum it up.`,
				s.usage,
			),
		);
		summary = { ...summary, corrections: summary.corrections.map((c) => withSlug(c, lexicon)) };
		s.summary = summary;
		s.endedAt = now.toISOString();
		if (input.ms && Number.isFinite(input.ms)) s.ms = Math.round(input.ms);
		const counts = speakCounts(s.turns);
		const xp = speakXp(counts.learner, counts.repaired, counts.clear);
		s.xp = xp;
		const scored = s.turns.filter((t) => t.role === "learner" && t.pron);
		if (scored.length)
			s.pron = {
				average: Math.round(scored.reduce((n, t) => n + t.pron!.overall, 0) / scored.length),
				lines: scored.length,
				clear: counts.clear,
				engine: scored[scored.length - 1]!.pron!.engine,
			};
		const slugs = [...new Set(summary.corrections.map((c) => c.slug).filter((x): x is string => !!x))];
		const queued = slugs.length ? enqueueWords(slugs, now) : [];
		s.queued = queued;
		speakStore.put(s);
		speakStore.index(s);
		const p = progressStore.read();
		const key = dayKey(now, input.tz);
		const day = (p.days[key] ??= { xp: 0, lessons: 0, reps: 0, reviews: 0 });
		day.speaks = (day.speaks ?? 0) + 1;
		day.xp += xp;
		addMinutes(day, "speak", sessionMs({ ms: s.ms, activeMs: input.activeMs }));
		p.xp += xp;
		const slips = summary.corrections.map((c) => correctionSlip(c, lexicon));
		for (const hit of slips) {
			if (hit)
				p.units[hit.drill] = recordSpokenSlip(
					p.units[hit.drill] ?? { lessons: 0, reps: 0, correct: 0 },
					hit.cell,
					hit.slip,
				);
		}
		progressStore.write(p);
		try {
			appendLessonLog({
				id: s.id,
				at: now.toISOString(),
				day: key,
				unit: s.scene,
				mode: "speak",
				ms: s.ms,
				xp,
				correct: counts.repaired,
				total: counts.prompts,
				perfect: summary.corrections.length === 0 && !summary.unreadable,
				queued,
				reps: summary.corrections.map((c, i) => {
					const hit = slips[i];
					return {
						itemId: `${s.id}#${i}`,
						kind: c.kind,
						unit: s.scene,
						slug: c.slug ?? "",
						lemma: c.lemma ?? "",
						gloss: "",
						sentence: c.right,
						translation: "",
						answer: c.right,
						given: c.yours,
						verdict: "wrong",
						assisted: false,
						hint: c.rule,
						...(hit ? { drill: hit.drill, slip: hit.slip, ...(hit.gender ? { gender: hit.gender } : {}) } : {}),
					};
				}),
			});
		} catch (err) {
			console.warn("[speak] could not append the lesson log:", err instanceof Error ? err.message : err);
		}
		return { session: s, xp, queued, summary: progressSummary(input.tz, now), report: pronunciationReport() };
	});
}

export function correctionSlip(
	c: SpeakCorrection,
	lexicon: Lexicon | null,
): { drill: UnitId; slip: FormSlip; cell: FirstTryCell; gender?: string } | null {
	const entry = c.slug ? lexicon?.bySlug.get(c.slug) : undefined;
	const hit = entry ? spokenSlip(entry, c.yours, c.right, tag()) : undefined;
	if (!entry || !hit) return null;
	return {
		drill: hit.drill,
		slip: hit.slip,
		cell: atlasCellOf(hit.drill, entry.gender),
		...(entry.gender ? { gender: entry.gender } : {}),
	};
}

function withSlug(c: SpeakCorrection, lexicon: Lexicon | null): SpeakCorrection {
	if (!lexicon) return c;
	const none = new Set<string>();
	const tryForm = (form: string) => resolveWord(lexicon, form, none, { stem: true });
	let entry = c.lemma ? tryForm(c.lemma) : undefined;
	if (!entry) {
		const mine = new Set(c.yours.toLocaleLowerCase(tag()).split(/[^\p{L}]+/u));
		for (const w of c.right.split(/[^\p{L}]+/u)) {
			if (!w || mine.has(w.toLocaleLowerCase(tag()))) continue;
			entry = tryForm(w);
			if (entry) break;
		}
	}
	return entry ? { ...c, lemma: entry.sk, slug: entry.slug } : c;
}

export function speakDrop(id: string): void {
	const s = speakStore.get(id);
	if (!s || s.endedAt) return;
	s.endedAt = new Date().toISOString();
	speakStore.put(s);
	speakStore.index(s);
}
