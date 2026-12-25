import { Type } from "typebox";
import { isSaveableKey } from "@/src/core";
import { apiRoute, readJson } from "@/src/server/api-route";
import { deleteKey, keyStatus, saveKey, setKeyEnabled } from "@/src/server/keys";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const SaveBody = Type.Object({ value: Type.String() });
const EnableBody = Type.Object({ enabled: Type.Boolean() });

function unknownKey(id: string): Response {
	return Response.json({ error: `There is no key called ${id}` }, { status: 404 });
}

export const PUT = apiRoute(async function PUT(request: Request, { params }: Params) {
	const { id } = await params;
	if (!isSaveableKey(id)) return unknownKey(id);
	const { value } = await readJson(request, SaveBody, "body must be {value: string}");
	const saved = saveKey(id, value);
	return saved.ok ? Response.json({ status: saved.status }) : Response.json({ error: saved.error }, { status: 400 });
});

export const PATCH = apiRoute(async function PATCH(request: Request, { params }: Params) {
	const { id } = await params;
	if (!keyStatus(id).present) return unknownKey(id);
	const { enabled } = await readJson(request, EnableBody, "body must be {enabled: boolean}");
	return Response.json({ status: setKeyEnabled(id, enabled) });
});

export const DELETE = apiRoute(async function DELETE(_request: Request, { params }: Params) {
	const { id } = await params;
	if (!isSaveableKey(id) && keyStatus(id).source !== "file") return unknownKey(id);
	return Response.json({ status: deleteKey(id) });
});
