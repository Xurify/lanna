import { apiRoute, publicErrorMessage } from "@/src/server/api-route";
import { analyzeFragments } from "@/src/server/fragments";
import { NoCaptionsError } from "@/src/server/watch-tracks";
import { isVideoId } from "@/src/core";

export const dynamic = "force-dynamic";

export const GET = apiRoute(async function GET(req: Request) {
	const id = new URL(req.url).searchParams.get("id");
	if (!id || !isVideoId(id)) return Response.json({ message: "id is required" }, { status: 400 });
	try {
		return Response.json(await analyzeFragments(id, { signal: req.signal }));
	} catch (err) {
		const message = publicErrorMessage(err);
		if (err instanceof NoCaptionsError) return Response.json({ message, noCaptions: true }, { status: 422 });
		return Response.json({ message }, { status: /minutes long|empty/.test(message) ? 422 : 502 });
	}
});
