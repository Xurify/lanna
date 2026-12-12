import { redirect } from "next/navigation";
import { Today } from "@/components/today";
import {
	datedScenesForToday,
	dayLog,
	languageDay,
	lineState,
	outsideState,
	prepareCorpus,
	progressSummary,
	readSettingsRecord,
	skillProgress,
	stageNow,
} from "@/src/server";
import { slotsConfigured } from "@/src/core";

export const metadata = { title: { absolute: "Today · Lanna" } };

export const dynamic = "force-dynamic";

export default function HomePage() {
	try {
		prepareCorpus();
	} catch {}
	const record = readSettingsRecord();
	let summary = null;
	try {
		summary = progressSummary(new Date().getTimezoneOffset());
	} catch {
		summary = null;
	}
	if (summary && !summary.goal.onboardedAt) redirect("/start");
	let day = null;
	try {
		day = languageDay(new Date().getTimezoneOffset());
	} catch {
		day = null;
	}
	let dated = null;
	try {
		dated = datedScenesForToday();
	} catch {
		dated = null;
	}
	let line = null;
	try {
		line = lineState();
	} catch {
		line = null;
	}
	let stage = null;
	try {
		stage = stageNow();
	} catch {
		stage = null;
	}
	const timezoneOffset = new Date().getTimezoneOffset();
	let skills = null;
	try {
		skills = skillProgress(new Date(), timezoneOffset);
	} catch {}
	const todayIso = new Date(Date.now() - timezoneOffset * 60_000).toISOString().slice(0, 10);
	let initialDayLog = null;
	try {
		initialDayLog = dayLog(todayIso, timezoneOffset);
	} catch {
		initialDayLog = null;
	}
	let initialOutside = null;
	try {
		initialOutside = outsideState(new Date(), timezoneOffset);
	} catch {
		initialOutside = null;
	}
	return (
		<Today
			initialConfigured={slotsConfigured(record?.models)}
			initialSummary={summary}
			skills={skills}
			initialDay={day}
			initialLine={line}
			initialStage={stage}
			initialDated={dated}
			initialDayLog={initialDayLog}
			initialOutside={initialOutside}
		/>
	);
}
