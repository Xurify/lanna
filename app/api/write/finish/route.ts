import { apiRoute, readJsonBody, tzOffset } from "@/src/server/api-route";
import { finishWritten, type FinishedSlip } from "@/src/server/written-text";
import { MISSED_WORDS_PROMPT_ID, writingPrompt } from "@/src/core";

export const dynamic = "force-dynamic";

const MAX_MS = 3_600_000;
const MAX_SLIPS = 200;
const MAX_FIX = 200;

function slipOf(value: unknown): FinishedSlip | null {
	const slip = value as { id?: unknown; help?: unknown; fix?: unknown } | null;
	if (!slip || typeof slip.id !== "string" || !Number.isInteger(slip.help)) return null;
	if (slip.fix !== undefined && (typeof slip.fix !== "string" || slip.fix.length > MAX_FIX)) return null;
	return { id: slip.id, help: slip.help as number, ...(typeof slip.fix === "string" ? { fix: slip.fix } : {}) };
}

export const POST = apiRoute(async function POST(req: Request) {
	const body = (await readJsonBody(req)) as {
		text?: unknown;
		prompt?: unknown;
		slips?: unknown;
		ms?: unknown;
		tz?: unknown;
	} | null;
	const slips = Array.isArray(body?.slips) && body.slips.length <= MAX_SLIPS ? body.slips.map(slipOf) : null;
	if (!body || typeof body.text !== "string" || !slips || slips.some((slip) => slip === null))
		return Response.json({ message: "The text and its spots are required." }, { status: 400 });
	const prompt =
		typeof body.prompt === "string" && (body.prompt === MISSED_WORDS_PROMPT_ID || writingPrompt(body.prompt))
			? body.prompt
			: "free";
	const ms = typeof body.ms === "number" && Number.isFinite(body.ms) && body.ms > 0 ? Math.min(body.ms, MAX_MS) : 0;
	try {
		return Response.json(
			finishWritten({ text: body.text, prompt, slips: slips as FinishedSlip[], ms, tz: tzOffset(body.tz) }),
		);
	} catch (error) {
		return Response.json({ message: (error as Error).message }, { status: 400 });
	}
});
