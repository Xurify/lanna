import type { TargetLadderKind } from "@/src/core";
import {
	BODY_LIMITS,
	bodyTooLarge,
	completeLadderRung,
	dismissTargetLadder,
	resetTargetLadder,
	speakTargetLadder,
	upcomingSpeakTargetLadder,
	watchTargetLadder,
} from "@/src/server";

export const dynamic = "force-dynamic";

function tzOf(value: unknown): number | undefined {
	const parsed = Number(value);
	return Number.isFinite(parsed) && Math.abs(parsed) <= 840 ? parsed : undefined;
}

function isKind(value: unknown): value is TargetLadderKind {
	return value === "watch" || value === "speak";
}

export async function GET(req: Request) {
	const url = new URL(req.url);
	const kind = url.searchParams.get("kind");
	const id = url.searchParams.get("id");
	const tz = tzOf(url.searchParams.get("tz"));
	if (!isKind(kind)) {
		return Response.json({ message: "kind must be watch or speak" }, { status: 400 });
	}
	if (kind === "watch") {
		if (!id) return Response.json({ message: "id is required for watch" }, { status: 400 });
		return Response.json({ ladder: watchTargetLadder(id, tz) });
	}
	return Response.json({ ladder: id ? speakTargetLadder(id, tz) : upcomingSpeakTargetLadder(tz) });
}

export async function POST(req: Request) {
	const oversized = bodyTooLarge(req, BODY_LIMITS.json);
	if (oversized) return oversized;
	const body = (await req.json().catch(() => null)) as {
		action?: unknown;
		kind?: unknown;
		targetId?: unknown;
		day?: unknown;
		note?: unknown;
		missedWords?: unknown;
		tz?: unknown;
	} | null;
	if (!body || !isKind(body.kind) || typeof body.targetId !== "string" || !body.targetId.trim()) {
		return Response.json({ message: "kind and targetId are required" }, { status: 400 });
	}
	const tz = tzOf(body.tz);
	if (body.action === "dismiss") {
		dismissTargetLadder(body.kind, body.targetId);
		return Response.json({ ladder: null });
	}
	if (body.action === "reset") {
		resetTargetLadder(body.kind, body.targetId);
		const ladder = body.kind === "watch" ? watchTargetLadder(body.targetId, tz) : speakTargetLadder(body.targetId, tz);
		return Response.json({ ladder });
	}
	if (body.action === "complete") {
		const day = typeof body.day === "number" ? Math.round(body.day) : NaN;
		if (!Number.isInteger(day) || day < 1 || day > 5) {
			return Response.json({ message: "day must be an integer 1..5" }, { status: 400 });
		}
		const note = typeof body.note === "string" ? body.note.slice(0, 240) : undefined;
		const missedWords = Array.isArray(body.missedWords)
			? body.missedWords.filter((word): word is string => typeof word === "string").slice(0, 20)
			: undefined;
		const ladder = completeLadderRung({
			kind: body.kind,
			targetId: body.targetId,
			day,
			note,
			missedWords,
			tz,
		});
		return Response.json({ ladder });
	}
	return Response.json({ message: "unknown action" }, { status: 400 });
}
