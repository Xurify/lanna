import { apiRoute, readJsonBody } from "@/src/server/api-route";
import { shownProfiles, type LanguageProfile } from "@/config";
import { profileStatus, selectProfile } from "@/src/server/language";
import { secureRequest } from "@/src/server/remote-access";
import { deviceLanguageCookie } from "@/src/core";

export const dynamic = "force-dynamic";

export const GET = apiRoute(async function GET() {
	return Response.json(profileStatus());
});

export const POST = apiRoute(async function POST(req: Request) {
	const body = (await readJsonBody(req)) as { active?: unknown } | null;
	if (typeof body?.active !== "string" || !shownProfiles().includes(body.active)) {
		return Response.json({ message: "active must be a language in the list" }, { status: 400 });
	}
	const status = selectProfile(body.active as LanguageProfile);
	return Response.json(status, {
		headers: { "set-cookie": deviceLanguageCookie(status.active, secureRequest(req.url, req.headers)) },
	});
});
