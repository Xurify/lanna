import { getSelfTalkPromptById, spokenWordsPerMinute } from "@/src/core";
import { BODY_LIMITS, bodyTooLarge, completeSelfTalk, reviewSpokenPassage } from "@/src/server";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
	const oversized = bodyTooLarge(request, BODY_LIMITS.json);
	if (oversized) return oversized;

	const body = (await request.json().catch(() => null)) as {
		promptId?: unknown;
		activeSec?: unknown;
		transcript?: unknown;
		longestPauseMs?: unknown;
		debrief?: unknown;
		tz?: unknown;
	} | null;

	if (!body || typeof body.promptId !== "string" || !body.promptId.trim()) {
		return Response.json({ message: "promptId is required" }, { status: 400 });
	}

	const activeSec = typeof body.activeSec === "number" && Number.isFinite(body.activeSec) ? body.activeSec : 0;
	const transcript = typeof body.transcript === "string" ? body.transcript.slice(0, 5000) : "";
	const longestPauseMs =
		typeof body.longestPauseMs === "number" && Number.isFinite(body.longestPauseMs) ? body.longestPauseMs : 0;
	const tz = typeof body.tz === "number" && Math.abs(body.tz) <= 840 ? body.tz : undefined;
	const promptId = body.promptId.trim();

	try {
		const outcome = completeSelfTalk({
			promptId,
			activeSec,
			transcript,
			tz,
		});
		const prompt = getSelfTalkPromptById(promptId);
		const usedSet = new Set(outcome.usedWords.map((word) => word.sk));
		const missedWords = (prompt?.suggestedWords ?? []).filter((word) => !usedSet.has(word.sk)).map((word) => word.sk);
		const debrief = await reviewSpokenPassage({
			transcript,
			targetWords: (prompt?.suggestedWords ?? []).map((word) => word.sk),
			missedWords,
			longestPauseMs,
			judge: body.debrief !== false,
		});
		const wpm = spokenWordsPerMinute(transcript, outcome.activeSec * 1000);
		return Response.json({ ...outcome, wpm, debrief });
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		return Response.json({ message }, { status: 400 });
	}
}
