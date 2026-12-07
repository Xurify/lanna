import { DEFAULT_ALARM_REQUIRED_CORRECT, MAX_ALARM_REQUIRED_CORRECT, MIN_ALARM_REQUIRED_CORRECT } from "@/src/core";
import { alarmDrillFor } from "@/src/server";

export const dynamic = "force-dynamic";

function parseTimezoneOffset(request: Request): number | undefined {
	const raw = Number(new URL(request.url).searchParams.get("tz"));
	return Number.isFinite(raw) && Math.abs(raw) <= 840 ? raw : undefined;
}

function parseCount(request: Request): number {
	const raw = Number(new URL(request.url).searchParams.get("count"));
	if (!Number.isFinite(raw)) return DEFAULT_ALARM_REQUIRED_CORRECT;
	return Math.min(MAX_ALARM_REQUIRED_CORRECT, Math.max(MIN_ALARM_REQUIRED_CORRECT, Math.round(raw)));
}

export async function GET(request: Request) {
	const url = new URL(request.url);
	const languageId = url.searchParams.get("language")?.trim() || undefined;
	const payload = alarmDrillFor({
		count: parseCount(request),
		tz: parseTimezoneOffset(request),
		languageId,
	});
	return Response.json(payload);
}
