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
export {
	readSettings as readSettingsRecord,
	writeSettings as writeSettingsRecord,
	settingsStore,
} from "../store/settings.ts";
export { promptOverrides } from "../store/prompt-overrides.ts";
// The progress record (the grammar atlas reads each unit's counts).
export { progressStore } from "../store/progress.ts";
export { isValidSegmentPath } from "../core/prompt-segments.ts";
// The canonical segment discovery/resolution lives in the agent layer
// (composition is an agent concern); the barrel re-exports it for the
// routes — server→agent is the lawful direction (the turn gates precedent).
export { effectivePromptSegments, allSegmentPaths } from "../agent/prompt-segments.ts";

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
export { piTurnResponse } from "./turn/stream.ts";
export * from "./observability.ts";
export * from "./tasks.ts";
export * from "./model-error.ts";
export * from "./model-catalog.ts";
export { subscriptionsResponse } from "./subscriptions.ts";
export { subscriptionCredentials } from "./subscription-credentials-init.ts";
export { hasStoryModel, loadStoryEngine } from "./story-engine.ts";
export { storyEngine } from "./story-engine-sync.ts";
export { sessionCost } from "./pricing.ts";
// Lanna: language profiles + curriculum seeding, speech synthesis,
// spaced review, and the lexicon lookup the review page and tutor share.
export * from "./language.ts";
export { addEstimates, languageCatalog, removeLanguage, restoreLanguage, startLanguageAdd } from "./language-add.ts";
export { activeLanguage } from "./active-language.ts";
export * from "./reset.ts";
export * from "./storage.ts";
export * from "./tts.ts";
export * from "./review.ts";
export * from "./writing.ts";
export * from "./hard-words.ts";
export * from "./lesson.ts";
export * from "./session-acks.ts";
export { languageDay, setLanguageMinutes } from "./day-plan.ts";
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
export { speakStore } from "../store/speak.ts";
export * from "./watch.ts";
export * from "./discover.ts";
export * from "./fragments.ts";
export * from "./watch-sections.ts";
export * from "./watch-prep.ts";
export * from "./target-ladder.ts";
export { videoStore } from "../store/videos.ts";
export * from "./milestones.ts";
export * from "./notes.ts";
export * from "./outside.ts";
export * from "./dated-scene.ts";
export * from "./placement.ts";
export { storyStore } from "../store/stories.ts";
export { readingSourceStore, type ReadingSource } from "../store/reading-sources.ts";
export * from "./corpus-export.ts";
export * from "./backup.ts";
export * from "./usage-report.ts";
export { loadLexicon } from "../agent/lexicon.ts";
export { weakestTopics } from "../agent/learner-profile.ts";
export { activeProfile, shownProfiles, type LanguageProfile } from "../../config.ts";
export { languageOf } from "./request-language.ts";
export * from "./distractors.ts";
export * from "./word-bank.ts";
export * from "./common-words.ts";
export * from "./word-estimate.ts";
export { savedPhraseStore } from "../store/saved-phrases.ts";
export { knownWordStore } from "../store/known-words.ts";
export { cheatsheetStore } from "../store/cheatsheets.ts";
export * from "./cheatsheets.ts";
export * from "./sheet-listen.ts";
export { sheetPracticeStore } from "../store/sheet-practice.ts";
// Remote access (E21): the pairing and device-session API, for app/api/access and Settings.
export { desktopWindowRequest } from "./desktop-access.ts";
export {
	DEVICE_COOKIE,
	cleanDeviceName,
	clearDeviceCookie,
	deviceCookie,
	deviceNameFromAgent,
	formatCode,
	listeningPort,
	normalizeCode,
	clientAddress,
	fromThisComputer,
	readCookie,
	safeNext,
	secureRequest,
} from "./remote-access.ts";
export {
	canOpenTailscale,
	openTailscale,
	reconcileServe,
	serveMappedPort,
	servePointsElsewhere,
	serveState,
	startServe,
	type ServeState,
} from "./tailscale-serve.ts";
export {
	accessStatus,
	createPairingCode,
	disableRemoteAccess,
	enableRemoteAccess,
	readAccess,
	isPairedToken,
	redeemPairingCode,
	revokeDevice,
	revokeToken,
} from "./remote-access-store.ts";
export { signInWithPassword, webPasswordIsSet } from "./web-login-store.ts";
export * from "./daylog.ts";
export * from "./line.ts";
export * from "./stage.ts";
export * from "./body-limit.ts";
export * from "./self-talk.ts";
export * from "./freestyle.ts";
export * from "./islands.ts";
export { fillerKit } from "./fillers.ts";
export * from "./speak-live.ts";
export * from "./speaking-analysis.ts";
export * from "./learner-pdfs.ts";
export * from "./learner-images.ts";
export * from "./alarm.ts";
export { vetDrillForActiveLanguage } from "./practice-drill.ts";
