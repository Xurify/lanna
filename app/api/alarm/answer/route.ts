import { apiRoute, readJsonBody, publicErrorMessage, tzOffset } from "@/src/server/api-route";
import { answerAlarmDrillItem } from "@/src/server/alarm";

export const dynamic = "force-dynamic";

function finiteNumber(value: unknown, min = 0, max = 3_600_000): number | undefined {
	return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max ? value : undefined;
}

function targetOf(value: unknown) {
	if (!value || typeof value !== "object") return undefined;
	const { slug, lemma, gloss, sentence, at } = value as Record<string, unknown>;
	if (typeof slug !== "string" || typeof lemma !== "string" || typeof sentence !== "string") return undefined;
	if (typeof at !== "number" || !Number.isInteger(at) || at < 0 || at > sentence.length) return undefined;
	return { slug, lemma, gloss: typeof gloss === "string" ? gloss : "", sentence, at };
}

export const POST = apiRoute(async function POST(request: Request) {
	const body = (await readJsonBody(request)) as Record<string, unknown> | null;
	if (!body || (body.source !== "review" && body.source !== "blitz") || typeof body.given !== "string") {
		return Response.json({ message: "source and given are required" }, { status: 400 });
	}
	if (body.source === "review" && typeof body.cardId !== "string") {
		return Response.json({ message: "cardId is required for review items" }, { status: 400 });
	}
	if (body.source === "blitz" && typeof body.expected !== "string") {
		return Response.json({ message: "expected is required for blitz items" }, { status: 400 });
	}

	const timezoneOffset = tzOffset(body.tz);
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
			hints: finiteNumber(body.hints, 0, 2),
			target: targetOf(body.target),
		});
		return Response.json(outcome);
	} catch (error) {
		return Response.json({ message: publicErrorMessage(error) }, { status: 404 });
	}
});
