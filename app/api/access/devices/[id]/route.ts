import { apiRoute } from "@/src/server/api-route";
import { clearDeviceCookie, listeningPort, secureRequest } from "@/src/server/remote-access";
import { accessStatus, revokeDevice } from "@/src/server/remote-access-store";

export const dynamic = "force-dynamic";

export const DELETE = apiRoute(async function DELETE(
	request: Request,
	{ params }: { params: Promise<{ id: string }> },
) {
	const { id } = await params;
	const port = listeningPort(request.url);
	const askedAsThisDevice = accessStatus(request.headers, port).devices.some(
		(device) => device.id === id && device.current,
	);
	const headers = new Headers({ "Cache-Control": "no-store" });
	if (!(await revokeDevice(id))) {
		return Response.json({ error: "No such device." }, { status: 404, headers });
	}
	if (askedAsThisDevice) headers.append("Set-Cookie", clearDeviceCookie(secureRequest(request.url, request.headers)));
	return Response.json(accessStatus(request.headers, port), { headers });
});
