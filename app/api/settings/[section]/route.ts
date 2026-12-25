import { apiRoute, readJsonBody } from "@/src/server/api-route";
import { isSectionName, saveSection } from "@/src/server/settings-sections";

export const dynamic = "force-dynamic";

export const PUT = apiRoute(async function PUT(request: Request, { params }: { params: Promise<{ section: string }> }) {
	const { section } = await params;
	if (!isSectionName(section)) return Response.json({ error: `There are no "${section}" settings` }, { status: 404 });
	const saved = saveSection(section, await readJsonBody(request));
	if (!saved.ok) return Response.json({ error: saved.error }, { status: 400 });
	return Response.json({ settings: saved.settings });
});
