import { apiRoute, readJsonBody } from "@/src/server/api-route";
import { friendlyAiError } from "@/src/server/ai-status";
import { redactSecrets } from "@/src/server/keys";
import { checkWriting } from "@/src/server/writing";
import { WRITING_TARGETS } from "@/src/core";

export const POST = apiRoute(async function POST(req: Request) {
	const body = (await readJsonBody(req)) as { slugs?: unknown; text?: unknown } | null;
	if (
		!body ||
		typeof body.text !== "string" ||
		!Array.isArray(body.slugs) ||
		body.slugs.length > WRITING_TARGETS ||
		!body.slugs.every((slug) => typeof slug === "string" && slug.length <= 120)
	)
		return Response.json({ message: "A passage and up to three target words are required." }, { status: 400 });
	try {
		return Response.json(await checkWriting({ slugs: body.slugs, text: body.text }, { signal: req.signal }));
	} catch (error) {
		return Response.json({ message: redactSecrets(friendlyAiError(error)) }, { status: 400 });
	}
});
