/** POST /api/review/enqueue {slugs: string[]} — put specific words into the
 *  deck now (ahead of frequency order). Returns the slugs added. */

import { apiRoute, readJsonBody } from "@/src/server/api-route";
import { enqueueWords } from "@/src/server/review";

export const dynamic = "force-dynamic";

export const POST = apiRoute(async function POST(req: Request) {
	const body = (await readJsonBody(req)) as { slugs?: unknown } | null;
	const slugs = Array.isArray(body?.slugs)
		? body.slugs.filter((s): s is string => typeof s === "string").slice(0, 50)
		: [];
	return Response.json({ added: enqueueWords(slugs) });
});
