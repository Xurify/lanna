import { apiRoute } from "@/src/server/api-route";
import { lookupGrammarWords } from "@/src/server/grammar-lookup";

export const dynamic = "force-dynamic";

export const GET = apiRoute(async function GET(request: Request) {
	const url = new URL(request.url);
	const query = url.searchParams.get("q") ?? undefined;
	const slug = url.searchParams.get("slug") ?? undefined;
	const limitRaw = Number(url.searchParams.get("limit"));
	const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? limitRaw : 12;
	return Response.json(lookupGrammarWords({ query, slug, limit }));
});
