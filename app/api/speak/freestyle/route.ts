import { FREESTYLE_STAGES, type FreestyleBarTarget, type FreestyleStageId } from "@/src/core";
import { BODY_LIMITS, bodyTooLarge, completeFreestyle, freestylePlan } from "@/src/server";

export const dynamic = "force-dynamic";

const STAGE_IDS = new Set<string>(FREESTYLE_STAGES.map((stage) => stage.id));

function parseStage(value: unknown): FreestyleStageId | undefined {
	return typeof value === "string" && STAGE_IDS.has(value) ? (value as FreestyleStageId) : undefined;
}

function parseTargets(raw: unknown): FreestyleBarTarget[] {
	if (!Array.isArray(raw)) return [];
	const out: FreestyleBarTarget[] = [];
	for (const item of raw.slice(0, 16)) {
		if (!item || typeof item !== "object") continue;
		const candidate = item as Record<string, unknown>;
		const slug = typeof candidate.slug === "string" ? candidate.slug.trim() : "";
		const lemma = typeof candidate.lemma === "string" ? candidate.lemma.trim() : "";
		const gloss = typeof candidate.gloss === "string" ? candidate.gloss.trim() : "";
		if (!slug || !lemma) continue;
		const forms = Array.isArray(candidate.forms)
			? candidate.forms.filter((form): form is string => typeof form === "string").slice(0, 24)
			: [];
		const pairGroup =
			typeof candidate.pairGroup === "number" && Number.isFinite(candidate.pairGroup) ? candidate.pairGroup : null;
		out.push({
			slug,
			lemma,
			gloss,
			forms,
			pairGroup,
			fromDeck: candidate.fromDeck === true,
		});
	}
	return out;
}

export async function GET(request: Request) {
	const search = new URL(request.url).searchParams;
	const stage = parseStage(search.get("stage"));
	const rhymeParam = search.get("rhyme");
	const rhymePairs = rhymeParam === "1" ? true : rhymeParam === "0" ? false : undefined;
	const seedParam = Number(search.get("seed"));
	const seed = Number.isFinite(seedParam) && seedParam > 0 ? seedParam : undefined;
	return Response.json(freestylePlan({ stage, rhymePairs, seed }));
}

export async function POST(request: Request) {
	const oversized = bodyTooLarge(request, BODY_LIMITS.json);
	if (oversized) return oversized;

	const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
	if (!body) {
		return Response.json({ message: "Invalid JSON body" }, { status: 400 });
	}

	const stage = parseStage(body.stage) ?? "steady";
	const pass: 1 | 2 = body.pass === 2 ? 2 : 1;
	const bpm = typeof body.bpm === "number" && Number.isFinite(body.bpm) && body.bpm > 0 ? Math.round(body.bpm) : null;
	const rhymePairs = body.rhymePairs === true;
	const activeSec = typeof body.activeSec === "number" && Number.isFinite(body.activeSec) ? body.activeSec : 0;
	const talkingShare =
		typeof body.talkingShare === "number" && Number.isFinite(body.talkingShare) ? body.talkingShare : 0;
	const longestPauseMs =
		typeof body.longestPauseMs === "number" && Number.isFinite(body.longestPauseMs) ? body.longestPauseMs : 0;
	const transcript = typeof body.transcript === "string" ? body.transcript.slice(0, 5000) : "";
	const targets = parseTargets(body.targets);
	const tz = typeof body.tz === "number" && Math.abs(body.tz) <= 840 ? body.tz : undefined;

	try {
		const outcome = await completeFreestyle({
			stage,
			pass,
			bpm,
			rhymePairs,
			activeSec,
			talkingShare,
			longestPauseMs,
			transcript,
			targets,
			tz,
		});
		return Response.json(outcome);
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		return Response.json({ message }, { status: 400 });
	}
}
