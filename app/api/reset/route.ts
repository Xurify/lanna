/**
 * POST /api/reset {confirm: "RESET"} — start over on the active language
 * profile. The data folder is moved to data/backups/, not deleted.
 */

import { apiRoute, readJsonBody, publicErrorMessage } from "@/src/server/api-route";
import { dataLocations, resetProfileData } from "@/src/server/reset";

export const dynamic = "force-dynamic";

/** GET /api/reset — where the data and the backups are. */
export const GET = apiRoute(async function GET() {
	return Response.json(dataLocations());
});

export const POST = apiRoute(async function POST(req: Request) {
	const body = (await readJsonBody(req)) as { confirm?: unknown } | null;
	if (body?.confirm !== "RESET") {
		return Response.json({ error: 'confirm must be "RESET"' }, { status: 400 });
	}
	try {
		return Response.json({ ok: true, ...resetProfileData() });
	} catch (err) {
		return Response.json({ error: publicErrorMessage(err, "reset failed") }, { status: 500 });
	}
});
