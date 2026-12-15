import { apiRoute } from "@/src/server/api-route";
import { DEVICE_COOKIE, clearDeviceCookie, readCookie, secureRequest } from "@/src/server/remote-access";
import { revokeToken } from "@/src/server/remote-access-store";

export const dynamic = "force-dynamic";

export const POST = apiRoute(async function POST(request: Request) {
	const token = readCookie(request.headers, DEVICE_COOKIE);
	if (token) await revokeToken(token);
	const headers = new Headers({ "Cache-Control": "no-store" });
	headers.append("Set-Cookie", clearDeviceCookie(secureRequest(request.url, request.headers)));
	return Response.json({ ok: true }, { headers });
});
