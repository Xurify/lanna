import { Type } from "typebox";
import { apiRoute, readJson } from "@/src/server/api-route";
import { isWritableAuthKey, keyStatuses, deleteKey, saveKey, setKeyEnabled } from "@/src/server/keys";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const SaveKeyBody = Type.Object({ value: Type.String() });
const EnableKeyBody = Type.Object({ enabled: Type.Boolean() });

export const PUT = apiRoute(async function PUT(req: Request, { params }: Params) {
	const { id } = await params;
	if (!isWritableAuthKey(id)) {
		return Response.json({ error: `unknown key "${id}"` }, { status: 404 });
	}
	const { value } = await readJson(req, SaveKeyBody, "body must be {value: string}");
	const result = saveKey(id, value);
	if (!result.ok) return Response.json({ error: result.error }, { status: 400 });
	return Response.json({ status: result.status });
});

export const DELETE = apiRoute(async function DELETE(_req: Request, { params }: Params) {
	const { id } = await params;
	const unknownInFile = keyStatuses().some((s) => s.id === id && !s.info && s.source === "file");
	if (!isWritableAuthKey(id) && !unknownInFile) {
		return Response.json({ error: `unknown key "${id}"` }, { status: 404 });
	}
	return Response.json({ status: deleteKey(id) });
});

export const PATCH = apiRoute(async function PATCH(req: Request, { params }: Params) {
	const { id } = await params;
	if (!keyStatuses().some((s) => s.id === id && s.present)) {
		return Response.json({ error: `no stored key "${id}"` }, { status: 404 });
	}
	const { enabled } = await readJson(req, EnableKeyBody, "body must be {enabled: boolean}");
	return Response.json({ status: setKeyEnabled(id, enabled) });
});
