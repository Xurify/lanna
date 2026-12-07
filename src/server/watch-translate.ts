import type { PiEngine } from "../agent/models.ts";
import { captionLanguageName, type LanguageInfo } from "../core/language.ts";
import { languageName, type Lang } from "../core/onboarding.ts";
import { activeLanguage } from "./active-language.ts";
import { QUESTION_PLAN, questionsFrom, type StoryQuestion, type StoryUsage } from "../core/reading.ts";
import { parseTranslations } from "../core/watch.ts";
import { questionLine, type KnownWords } from "./reading.ts";
import { usageStep } from "./usage-step.ts";
import { code } from "./watch-tracks.ts";

// ─── Translation and questions on the cheap slot ────────────────────────────

type PromptLang = Pick<LanguageInfo, "english" | "promptExamples">;

function translateSystem(lang: PromptLang = activeLanguage(), into: string = "English"): string {
	const name = lang.english;
	const x = lang.promptExamples ?? {};
	return `You translate the lines of a ${name} video's subtitles into natural ${into} for a learner who watches with both languages on screen. You answer with ONE JSON object and nothing else: {"t": ["...", "..."]} — exactly one ${into} string per ${name} line, in the same order, the same count.

Rules:
- One ${into} string per line, covering only that line's own words: never pull in words from the next line or repeat the previous one.
- Lines are cut by length, so a sentence often runs across lines. Read the lines around each one to see what it means, then write the line as natural ${into} for its own words. A line that stops mid-sentence ends with "…", and the line that carries on starts with "…".
- Automatic captions have no punctuation, wrong words, false starts and repeats${x.captionNoise ? ` (${x.captionNoise})` : ""}: translate what the speaker most likely meant, and say a repeat or false start once.
- Keep names as they are. Keep it plain; no notes, no brackets, no alternatives.`;
}

function renderSystem(name: string = activeLanguage().english): string {
	return `You rewrite the lines of a video's subtitles into ${name}, for a language app that measures how much of the video a ${name} learner already knows. The subtitles are in a closely related language (the ask names it). You answer with ONE JSON object and nothing else: {"t": ["...", "..."]} — exactly one ${name} string per line, in the same order, the same count.

Rules:
- Say each line the way a ${name} speaker would say it, with the same meaning and as close to the original words as ${name} allows: change a word only where the two languages differ (spelling, endings, vocabulary), and leave a word that is the same in both.
- Never summarize, add or drop words; a line that stops mid-sentence stays cut, and the lines around it are context only.
- Keep names as they are. Keep it plain; no notes, no brackets, no alternatives.`;
}

function questionsSystem(name: string = activeLanguage().english): string {
	return `You write comprehension questions in ${name} about a video, for one learner inside a language app. You answer with ONE JSON object and nothing else: {"questions": [{"kind": "recall", "q": "...", "options": ["...", "...", "..."], "answer": 0}]}.

Rules:
- The questions test whether the video was understood: what was said, why, what someone meant. Never grammar, never trivia the video did not say.
- Write the questions and the options at the learner's level, in simple ${name} the learner can read; the options short and all the same shape; the wrong ones plausible (things the video mentions, or a near meaning), never silly. The right one at a different index each time. "answer" is the index of the right option.
- Follow the brief's plan: that many questions, of those kinds in that order, with that many options each; mark each question with its "kind".`;
}

let cachedRunSubagent: typeof import("../agent/subagents/pi-run.ts").runSubagent | null = null;

export async function ask(engine: PiEngine, system: string, prompt: string, usage: StoryUsage): Promise<string> {
	cachedRunSubagent ??= (await import("../agent/subagents/pi-run.ts")).runSubagent;
	const { text } = await cachedRunSubagent([], {
		role: "researcher",
		engine,
		systemPrompt: system,
		prompt,
		maxTurns: 1,
		onUsage: (u) => usage.steps.push(usageStep(u)),
	});
	return text;
}

/** Lines per translation call: enough context to translate well, few
 *  enough that a miscount is cheap to redo. */
const TRANSLATE_CHUNK = 40;

/** What a chunked ask wants of the model: the translation of the lines, or
 *  (foreign captions) their Slovak rendering. */
interface ChunkJob {
	system: () => string;
	/** The line before the lines to do, e.g. "Translate these 40 lines, one English string each". */
	ask: (n: number) => string;
	/** What the context lines are not asked for. */
	skip: string;
}
const translateJob = (into: string): ChunkJob => ({
	system: () => translateSystem(activeLanguage(), into),
	ask: (n) => `Translate these ${n} lines into ${into}, one string each, same order`,
	skip: "translate",
});
const RENDER_JOB: ChunkJob = {
	system: () => renderSystem(),
	ask: (n) => `Rewrite these ${n} lines in ${activeLanguage().english}, one string each, same order`,
	skip: "rewrite",
};

export async function translateLines(
	engine: PiEngine,
	lines: readonly string[],
	usage: StoryUsage,
	title: string,
	trackLang: string = code(),
	into: Lang = "en",
): Promise<string[]> {
	const foreign =
		trackLang !== code()
			? `These subtitles are in ${captionLanguageName(trackLang)}, not ${activeLanguage().english}: translate what is said.`
			: "";
	return askInChunks(engine, lines, usage, title, foreign, translateJob(languageName(into)));
}

/** Foreign captions only: each line said in Slovak, so the known-word share can
 *  be measured on Slovak words. One line per line; "" for a line the model
 *  could not count back. */
export async function renderInLanguage(
	engine: PiEngine,
	lines: readonly string[],
	usage: StoryUsage,
	title: string,
	trackLang: string,
): Promise<string[]> {
	return askInChunks(
		engine,
		lines,
		usage,
		title,
		`These subtitles are in ${captionLanguageName(trackLang)}.`,
		RENDER_JOB,
	);
}

const TRANSLATE_CONCURRENCY = 3;

async function askInChunks(
	engine: PiEngine,
	lines: readonly string[],
	usage: StoryUsage,
	title: string,
	foreign: string,
	job: ChunkJob,
): Promise<string[]> {
	const chunks: Array<{ chunk: readonly string[]; before: readonly string[]; after: readonly string[]; from: number }> =
		[];
	for (let at = 0; at < lines.length; at += TRANSLATE_CHUNK) {
		const chunk = lines.slice(at, at + TRANSLATE_CHUNK);
		chunks.push({
			chunk,
			before: lines.slice(Math.max(0, at - 3), at),
			after: lines.slice(at + chunk.length, at + chunk.length + 3),
			from: at + 1,
		});
	}
	if (chunks.length <= 1) {
		const single = chunks[0];
		return single
			? translateChunk(
					engine,
					single.chunk,
					single.before,
					single.after,
					single.from,
					lines.length,
					title,
					usage,
					foreign,
					job,
				)
			: [];
	}
	const results: string[][] = new Array(chunks.length);
	let nextIndex = 0;
	const worker = async () => {
		while (nextIndex < chunks.length) {
			const currentIndex = nextIndex;
			nextIndex += 1;
			const spec = chunks[currentIndex]!;
			results[currentIndex] = await translateChunk(
				engine,
				spec.chunk,
				spec.before,
				spec.after,
				spec.from,
				lines.length,
				title,
				usage,
				foreign,
				job,
			);
		}
	};
	await Promise.all(Array.from({ length: Math.min(TRANSLATE_CONCURRENCY, chunks.length) }, worker));
	return results.flat();
}

/** One chunk asked for as a whole, then once more. A chunk the model still
 *  miscounts is split in two, and each half is asked on its own with the
 *  lines around it as context: a shorter ask miscounts less often. */
async function translateChunk(
	engine: PiEngine,
	chunk: readonly string[],
	before: readonly string[],
	after: readonly string[],
	from: number,
	total: number,
	title: string,
	usage: StoryUsage,
	foreign: string,
	job: ChunkJob,
): Promise<string[]> {
	const prompt = [
		`Video: "${title}". Lines ${from}–${from + chunk.length - 1} of ${total}.`,
		foreign,
		before.length
			? `For context, the lines just before (do not ${job.skip} these):\n${before.map((l) => `  ${l}`).join("\n")}`
			: "",
		after.length
			? `For context, the lines just after (do not ${job.skip} these):\n${after.map((l) => `  ${l}`).join("\n")}`
			: "",
		`${job.ask(chunk.length)}:\n${JSON.stringify(chunk, null, 0)}`,
	]
		.filter(Boolean)
		.join("\n\n");
	let lastError: unknown;
	for (let attempt = 0; attempt < 2; attempt++) {
		try {
			return parseTranslations(
				await ask(
					engine,
					job.system(),
					attempt
						? `${prompt}\n\nYour last answer had the wrong number of lines. Return exactly ${chunk.length}.`
						: prompt,
					usage,
				),
				chunk.length,
			);
		} catch (err) {
			lastError = err;
		}
	}
	const failed = lastError instanceof Error ? lastError : new Error(String(lastError));
	if (chunk.length < 2) {
		// A line the model cannot count back into its answer stays in the
		// video with no English, rather than refusing the whole video; the
		// blanks are counted and shown.
		if (/^(the model returned|the model's|no JSON)/.test(failed.message)) return chunk.map(() => "");
		throw failed;
	}
	const half = Math.ceil(chunk.length / 2);
	const first = await translateChunk(
		engine,
		chunk.slice(0, half),
		before,
		[...chunk.slice(half), ...after].slice(0, 3),
		from,
		total,
		title,
		usage,
		foreign,
		job,
	);
	const second = await translateChunk(
		engine,
		chunk.slice(half),
		[...before, ...chunk.slice(0, half)].slice(-3),
		after,
		from + half,
		total,
		title,
		usage,
		foreign,
		job,
	);
	return [...first, ...second];
}

export async function questionsFor(
	engine: PiEngine,
	segments: readonly { sk: string; en: string }[],
	k: KnownWords,
	title: string,
	usage: StoryUsage,
): Promise<StoryQuestion[]> {
	const plan = QUESTION_PLAN[k.level];
	// The whole transcript when it fits; the Slovak alone past that.
	const full = segments.map((s) => `${s.sk} — ${s.en}`).join("\n");
	const transcript =
		full.length <= 24_000
			? full
			: segments
					.map((s) => s.sk)
					.join("\n")
					.slice(0, 30_000);
	const prompt = [
		`Video: "${title}".`,
		`Learner level: ${k.level}.`,
		questionLine(k.level),
		`Transcript (${activeLanguage().english}${full.length <= 24_000 ? " — English" : ""}):\n${transcript}`,
	].join("\n\n");
	const text = await ask(engine, questionsSystem(), prompt, usage);
	const start = text.indexOf("{");
	const end = text.lastIndexOf("}");
	let raw: unknown = null;
	try {
		raw = JSON.parse(text.slice(start, end + 1));
	} catch {
		return [];
	}
	return questionsFrom((raw as { questions?: unknown })?.questions)
		.slice(0, plan.count)
		.map((q, i) => (q.kind ? q : { ...q, kind: plan.kinds[i] ?? "recall" }));
}
