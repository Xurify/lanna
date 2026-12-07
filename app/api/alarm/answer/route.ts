import { answerAlarmDrillItem, BODY_LIMITS, bodyTooLarge } from "@/src/server";

export const dynamic = "force-dynamic";

function finiteNumber(value: unknown, min = 0, max = 3_600_000): number | undefined {
	return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max ? value : undefined;
}

export async function POST(request: Request) {
	const oversized = bodyTooLarge(request, BODY_LIMITS.json);
	if (oversized) return oversized;

	const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
	if (!body || (body.source !== "review" && body.source !== "blitz") || typeof body.given !== "string") {
		return Response.json({ message: "source and given are required" }, { status: 400 });
	}
	if (body.source === "review" && typeof body.cardId !== "string") {
		return Response.json({ message: "cardId is required for review items" }, { status: 400 });
	}
	if (body.source === "blitz" && typeof body.expected !== "string") {
		return Response.json({ message: "expected is required for blitz items" }, { status: 400 });
	}

	const timezoneOffset =
		typeof body.tz === "number" && Number.isFinite(body.tz) && Math.abs(body.tz) <= 840 ? body.tz : undefined;
	const alternatives = Array.isArray(body.alternatives)
		? body.alternatives.filter((entry): entry is string => typeof entry === "string").slice(0, 8)
		: undefined;

	try {
		const outcome = answerAlarmDrillItem({
			source: body.source,
			cardId: typeof body.cardId === "string" ? body.cardId : undefined,
			expected: typeof body.expected === "string" ? body.expected : undefined,
			alternatives,
			given: body.given,
			spans: body.spans,
			ms: finiteNumber(body.ms),
			activeMs: finiteNumber(body.activeMs),
			tz: timezoneOffset,
			languageId: typeof body.languageId === "string" ? body.languageId : undefined,
		});
		return Response.json(outcome);
	} catch (error) {
		return Response.json({ message: error instanceof Error ? error.message : String(error) }, { status: 404 });
	}
}
