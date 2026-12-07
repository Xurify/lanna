/**
 * THE SERVER-SIDE SURFACE — the only src module (besides the core barrel)
 * that app/ may import. Route handlers and server components come through
 * here; nothing under app/ touches src/store or src/agent directly.
 */

export * from "./turn/request.ts";
export * from "./events-stream.ts";
export * from "./chats.ts";
export * from "./steers.ts";
export * from "./stores.ts";
// The settings record + prompt overrides (settings-storage wave, 2026-09-19).
// The *Record aliases keep the app/api/settings routes explicit about which
// seam they touch (the raw record, not the chat-section convenience view).
export { readSettings as readSettingsRecord } from "../store/settings.ts";
// The progress record (the grammar atlas reads each unit's counts).
export { progressStore } from "../store/progress.ts";

// The auth/keys composition (auth-keys wave, 2026-09-19): the curated
// key catalog + the env-reflecting store behind GET/PUT/DELETE /api/keys.
// Importing this module runs the idempotent boot fill-gap — every consumer
// keeps its plain process.env reads (that seam is the point).
export * from "./keys.ts";
export * from "./search.ts";
export * from "./settings-body.ts";
export * from "./turn/liveness.ts";
export * from "./turn/registry.ts";
export * from "./turn/dismissals.ts";
export * from "./compaction.ts";
export * from "./observability.ts";
export * from "./tasks.ts";
export * from "./model-error.ts";
export * from "./model-catalog.ts";
// Lanna: language profiles + curriculum seeding, speech synthesis,
// spaced review, and the lexicon lookup the review page and tutor share.
export * from "./language.ts";
export { activeLanguage } from "./active-language.ts";
export * from "./reset.ts";
export * from "./storage.ts";
export * from "./tts.ts";
export * from "./review.ts";
export * from "./writing.ts";
export * from "./hard-words.ts";
export * from "./lesson.ts";
export * from "./session-acks.ts";
export { languageDay } from "./day-plan.ts";
export * from "./stamps.ts";
export * from "./mixups.ts";
export * from "./ai-status.ts";
export * from "./mistakes.ts";
export * from "./personal.ts";
// The chapter exam (Skúška, phase 6a, E14): the draw and its record.
export * from "./exam.ts";
export * from "./why.ts";
export * from "./reading.ts";
export * from "./chapter-stories.ts";
export * from "./story-audio.ts";
export * from "./read-import.ts";
export * from "./catch-mistake.ts";
export * from "./listen.ts";
export * from "./ear-gym.ts";
export * from "./speak.ts";
export * from "./fluency.ts";
export * from "./pronounce.ts";
export * from "./watch.ts";
export {
	elsewhereProfile,
	NoCaptionsError,
	notThisLanguage,
	spokenLanguage,
	type FetchedCaptions,
} from "./watch-tracks.ts";
export { groupWordsIntoCues, resolveTikTokChannelHandle, warmTranscriptionCheck } from "./watch-transcribe.ts";
export { extractJsonAfter, fetchCaptions, fetchTrack, fetchVideoMeta, pickTrack } from "./watch-captions.ts";
export { renderInLanguage, translateLines } from "./watch-translate.ts";
export { glossSegments, measurePlainLines, measureSegmentStats } from "./watch-gloss.ts";
export * from "./discover.ts";
export * from "./fragments.ts";
export * from "./watch-sections.ts";
export * from "./watch-prep.ts";
export * from "./target-ladder.ts";
export * from "./milestones.ts";
export * from "./notes.ts";
export * from "./outside.ts";
export * from "./dated-scene.ts";
export * from "./placement.ts";
export * from "./corpus-export.ts";
export * from "./backup.ts";
export * from "./usage-report.ts";
export { weakestTopics } from "../agent/learner-profile.ts";
export { activeProfile } from "../../config.ts";
export * from "./distractors.ts";
export * from "./word-bank.ts";
export * from "./common-words.ts";
export * from "./word-estimate.ts";
export { cheatsheetStore } from "../store/cheatsheets.ts";
export * from "./cheatsheets.ts";
export * from "./sheet-listen.ts";
export { DEVICE_COOKIE, safeNext } from "./remote-access.ts";
export { isPairedToken } from "./remote-access-store.ts";
export * from "./daylog.ts";
export * from "./line.ts";
export * from "./stage.ts";
export * from "./body-limit.ts";
export * from "./self-talk.ts";
export * from "./freestyle.ts";
export * from "./islands.ts";
export * from "./speak-live.ts";
export * from "./speaking-analysis.ts";
export * from "./learner-pdfs.ts";
export * from "./learner-images.ts";
export * from "./alarm.ts";
