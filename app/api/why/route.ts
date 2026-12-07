/**
 * POST /api/why {title, sentence, answer, lemma, given} — the chat that
 * explains a lesson sentence (src/server/why.ts). {id, reused}: reused
 * means an earlier chat for the same sentence was reopened and the client
 * must NOT send the prompt again.
 */

import { apiRoute, readJsonBody } from "@/src/server/api-route";
import { openWhy } from "@/src/server/why";

export const dynamic = "force-dynamic";

const str = (v: unknown, max = 600) => (typeof v === "string" ? v.slice(0, max) : "");

export const POST = apiRoute(async function POST(req: Request) {
	const body = (await readJsonBody(req)) as Record<string, unknown> | null;
	const sentence = str(body?.sentence);
	const answer = str(body?.answer);
	if (!sentence || !answer) return Response.json({ message: "sentence and answer are required" }, { status: 400 });
	return Response.json(
		openWhy({
			title: str(body?.title, 120),
			sentence,
			answer,
			lemma: str(body?.lemma, 80),
			given: str(body?.given),
			translation: str(body?.translation),
			focus: str(body?.focus, 120),
		}),
	);
});
