/**
 * POST /api/ear-gym {languageId, family, seed, round, answers, activeMs?, tz?, clientId?} —
 * a finished Ear Gym round: XP, the day's listening minutes, one lesson-log
 * rep per pair (src/server/ear-gym.ts). The trials are rebuilt from the seed,
 * so the target words are the server's own.
 */

import { EAR_GYM_ROUND } from "@/src/core";
import { BODY_LIMITS, bodyTooLarge, earGymTrials, recordEarGym, recordOnce, sessionClientId } from "@/src/server";

export const dynamic = "force-dynamic";

const MAX_ACTIVE_MS = 3_600_000;

const bad = (message: string) => Response.json({ message }, { status: 400 });

export async function POST(req: Request) {
	const oversized = bodyTooLarge(req, BODY_LIMITS.json);
	if (oversized) return oversized;
	const body = (await req.json().catch(() => null)) as {
		languageId?: unknown;
		family?: unknown;
		seed?: unknown;
		round?: unknown;
		answers?: unknown;
		activeMs?: unknown;
		tz?: unknown;
		clientId?: unknown;
	} | null;
	if (!body) return bad("a round is required");
	const languageId = typeof body.languageId === "string" ? body.languageId : "";
	const family = typeof body.family === "string" ? body.family.slice(0, 60) : "";
	const { seed, round } = body;
	if (typeof seed !== "number" || !Number.isSafeInteger(seed)) return bad("seed must be a whole number");
	if (typeof round !== "number" || !Number.isSafeInteger(round) || round < 0)
		return bad("round must be a whole number");
	if (
		!Array.isArray(body.answers) ||
		body.answers.length > EAR_GYM_ROUND ||
		!body.answers.every((a) => a === null || typeof a === "string")
	)
		return bad("answers must be one word or null per pair");
	const answers = body.answers.map((a) => (typeof a === "string" ? a.slice(0, 60) : null));
	const trials = earGymTrials(languageId, family, seed, round);
	if (!trials) return bad("no ear gym round for this language and sound");
	const tz = Number(body.tz);
	const activeMs =
		typeof body.activeMs === "number" && Number.isFinite(body.activeMs) && body.activeMs >= 0
			? Math.min(body.activeMs, MAX_ACTIVE_MS)
			: undefined;
	return Response.json(
		recordOnce("ear-gym", sessionClientId(body.clientId), () =>
			recordEarGym({
				trials,
				answers,
				activeMs,
				tz: Number.isFinite(tz) && Math.abs(tz) <= 840 ? tz : undefined,
			}),
		),
	);
}
