import { apiRoute, readJsonBody } from "@/src/server/api-route";
import { getChat } from "@/src/server/chats";
import { clampChatLevel, validateChatSettings } from "@/src/server/model-catalog";
import { parseSettingsBody } from "@/src/server/settings-body";
import { effectiveSettings, stores } from "@/src/server/stores";

export const PUT = apiRoute(async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
	const { id } = await params;
	if (!getChat(id)) return Response.json({ error: "Not found" }, { status: 404 });

	const body = await readJsonBody(req);
	const parsed = parseSettingsBody(body);
	if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });

	const verdict = validateChatSettings(parsed.settings);
	if (!verdict.ok) {
		return Response.json({ error: verdict.error, supported: verdict.supported }, { status: 400 });
	}

	const settings = clampChatLevel(parsed.settings, effectiveSettings().models.strong);
	stores.chatStore.saveSettings(id, settings);
	return Response.json({ settings });
});
