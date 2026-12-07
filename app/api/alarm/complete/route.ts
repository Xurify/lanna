import type { AnswerVerdict } from "@/src/core";
import { BODY_LIMITS, bodyTooLarge, completeAlarmDrill } from "@/src/server";

export const dynamic = "force-dynamic";

const VERDICTS = new Set<AnswerVerdict>(["exact", "accents", "wrong"]);

function boundedString(value: unknown, maxLength = 400): string | undefined {
	return typeof value === "string" ? value.slice(0, maxLength) : undefined;
}

function boundedNumber(value: unknown, max = 3_600_000): number | undefined {
	return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= max
		? Math.round(value)
		: undefined;
}

export async function POST(request: Request) {
	const oversized = bodyTooLarge(request, BODY_LIMITS.json);
	if (oversized) return oversized;

	const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
	if (!body || !Array.isArray(body.blitzReps)) {
		return Response.json({ message: "blitzReps array is required" }, { status: 400 });
	}

	const blitzReps = body.blitzReps.flatMap((entry) => {
		if (!entry || typeof entry !== "object") return [];
		const record = entry as Record<string, unknown>;
		if (
			typeof record.itemId !== "string" ||
			typeof record.slug !== "string" ||
			!VERDICTS.has(record.verdict as AnswerVerdict)
		) {
			return [];
		}
		return [
			{
				itemId: record.itemId.slice(0, 120),
				slug: record.slug.slice(0, 120),
				languageId: boundedString(record.languageId, 40),
				unit: boundedString(record.unit, 40),
				verdict: record.verdict as AnswerVerdict,
				given: boundedString(record.given, 200),
				answer: boundedString(record.answer, 200),
				sentence: boundedString(record.sentence, 600),
				translation: boundedString(record.translation, 600),
				lemma: boundedString(record.lemma, 120),
				gloss: boundedString(record.gloss, 200),
				latencyMs: boundedNumber(record.latencyMs, 300_000),
			},
		];
	});

	const timezoneOffset =
		typeof body.tz === "number" && Number.isFinite(body.tz) && Math.abs(body.tz) <= 840 ? body.tz : undefined;

	const result = completeAlarmDrill({
		languageId: boundedString(body.languageId, 40),
		blitzReps,
		ms: boundedNumber(body.ms),
		activeMs: boundedNumber(body.activeMs),
		tz: timezoneOffset,
		clientId: boundedString(body.clientId, 120),
	});

	return Response.json(result);
}
