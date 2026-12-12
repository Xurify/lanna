import type { TargetLadderKind } from "@/src/core";
import { apiRoute, readJsonBody, tzOffset } from "@/src/server/api-route";
import {
	completeLadderRung,
	recordListeningBaseline,
	dismissTargetLadder,
	resetTargetLadder,
	speakTargetLadder,
	upcomingSpeakTargetLadder,
	watchTargetLadder,
} from "@/src/server/target-ladder";

export const dynamic = "force-dynamic";

function isKind(value: unknown): value is TargetLadderKind {
	return value === "watch" || value === "speak";
}

export const GET = apiRoute(async function GET(req: Request) {
	const url = new URL(req.url);
	const kind = url.searchParams.get("kind");
	const id = url.searchParams.get("id");
	const tzParam = url.searchParams.get("tz");
	const tz = tzParam === null ? undefined : tzOffset(Number(tzParam));
	if (!isKind(kind)) {
		return Response.json({ message: "kind must be watch or speak" }, { status: 400 });
	}
	if (kind === "watch") {
		if (!id) return Response.json({ message: "id is required for watch" }, { status: 400 });
		return Response.json({ ladder: watchTargetLadder(id, tz) });
	}
	return Response.json({ ladder: id ? speakTargetLadder(id, tz) : upcomingSpeakTargetLadder(tz) });
});

export const POST = apiRoute(async function POST(req: Request) {
	const body = (await readJsonBody(req)) as {
		action?: unknown;
		kind?: unknown;
		targetId?: unknown;
		day?: unknown;
		sample?: unknown;
		practice?: unknown;
		missedWords?: unknown;
		tz?: unknown;
	} | null;
	if (!body || !isKind(body.kind) || typeof body.targetId !== "string" || !body.targetId.trim()) {
		return Response.json({ message: "kind and targetId are required" }, { status: 400 });
	}
	const tz = tzOffset(body.tz);
	if (body.action === "dismiss") {
		dismissTargetLadder(body.kind, body.targetId);
		return Response.json({ ladder: null });
	}
	if (body.action === "reset") {
		resetTargetLadder(body.kind, body.targetId);
		const ladder = body.kind === "watch" ? watchTargetLadder(body.targetId, tz) : speakTargetLadder(body.targetId, tz);
		return Response.json({ ladder });
	}
	if (body.action === "baseline" && body.kind === "watch") {
		const ladder = recordListeningBaseline(body.targetId, body.sample, tz);
		return ladder ? Response.json({ ladder }) : Response.json({ message: "Check every clip first." }, { status: 400 });
	}
	if (body.action === "skip" || body.action === "practice") {
		const day = typeof body.day === "number" ? body.day : NaN;
		if (!Number.isInteger(day) || day < 1 || day > 5) {
			return Response.json({ message: "day must be an integer 1..5" }, { status: 400 });
		}
		const current = body.kind === "watch" ? watchTargetLadder(body.targetId, tz) : speakTargetLadder(body.targetId, tz);
		const rung = current?.rungs.find((r) => r.status === "active");
		if (!rung || rung.day !== day) return Response.json({ ladder: current });
		const skipped = body.action === "skip";
		if (
			!skipped &&
			(body.kind !== "speak" || (rung.actionKind === "inline-recall" ? rung.actionKind : rung.href) !== body.practice)
		)
			return Response.json({ message: "Practice does not match this step." }, { status: 400 });
		const missedWords = Array.isArray(body.missedWords)
			? body.missedWords.filter((word): word is string => typeof word === "string").slice(0, 20)
			: undefined;
		const ladder = completeLadderRung({
			kind: body.kind,
			targetId: body.targetId,
			day,
			skipped,
			note: skipped ? "Skipped" : "Practiced",
			missedWords,
			tz,
		});
		return Response.json({ ladder });
	}
	return Response.json({ message: "unknown action" }, { status: 400 });
});
