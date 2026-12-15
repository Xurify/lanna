import { apiRoute, publicErrorMessage } from "@/src/server/api-route";
import { fromThisComputer, listeningPort } from "@/src/server/remote-access";
import { readAccess } from "@/src/server/remote-access-store";
import { serveState, startServe } from "@/src/server/tailscale-serve";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };
const NOT_THIS_COMPUTER = "Tailscale Serve is set up on this computer. Open Lanna on it.";

function refusedUnlessThisComputer(request: Request): Response | null {
	if (fromThisComputer(request.headers, request.headers.get("host"))) return null;
	return Response.json({ error: NOT_THIS_COMPUTER }, { status: 403, headers: NO_STORE });
}

export const GET = apiRoute(async function GET(request: Request) {
	const refused = refusedUnlessThisComputer(request);
	if (refused) return refused;
	return Response.json(await serveState(listeningPort(request.url)), { headers: NO_STORE });
});

export const POST = apiRoute(async function POST(request: Request) {
	const refused = refusedUnlessThisComputer(request);
	if (refused) return refused;
	if (!readAccess().enabled) {
		return Response.json({ error: "Turn on remote access first." }, { status: 409, headers: NO_STORE });
	}
	const started = await startServe(listeningPort(request.url));
	if (!started.ok)
		return Response.json(
			{ error: publicErrorMessage(started.message, "Couldn’t start Tailscale Serve.") },
			{ status: 500, headers: NO_STORE },
		);
	return Response.json(started.state, { headers: NO_STORE });
});
