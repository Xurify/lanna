/**
 * GET /api/access: the remote-access state for Settings → Devices (E21).
 * PUT turns it on or off. Turning it on hands the window that asked a session
 * as "This computer", so the computer that switched it on is not locked out of
 * its own app. Turning it off signs every device out.
 */
import { Type } from "typebox";
import { apiRoute, readJson } from "@/src/server/api-route";
import { desktopWindowRequest } from "@/src/server/desktop-access";
import {
	DEVICE_COOKIE,
	clearDeviceCookie,
	deviceCookie,
	listeningPort,
	readCookie,
	secureRequest,
} from "@/src/server/remote-access";
import { accessStatus, disableRemoteAccess, enableRemoteAccess, isPairedToken } from "@/src/server/remote-access-store";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };
const AccessBody = Type.Object({ enabled: Type.Boolean() });

export const GET = apiRoute(function GET(request: Request) {
	return Response.json(accessStatus(request.headers, listeningPort(request.url)), { headers: NO_STORE });
});

export const PUT = apiRoute(async function PUT(request: Request) {
	const body = await readJson(request, AccessBody, 'Send {"enabled": true} or {"enabled": false}.');
	const headers = new Headers(NO_STORE);
	const secure = secureRequest(request.url, request.headers);
	if (body.enabled) {
		const alreadyPaired = isPairedToken(readCookie(request.headers, DEVICE_COOKIE));
		const { token } = await enableRemoteAccess({
			issueThisComputer: !alreadyPaired && !desktopWindowRequest(request.headers),
		});
		if (token) headers.append("Set-Cookie", deviceCookie(token, secure));
	} else {
		await disableRemoteAccess();
		headers.append("Set-Cookie", clearDeviceCookie(secure));
	}
	return Response.json(accessStatus(request.headers, listeningPort(request.url)), { headers });
});
