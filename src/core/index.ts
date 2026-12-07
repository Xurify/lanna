/**
 * THE CORE PUBLIC API — the only module the shell (app/, components/) may
 * import. Everything exported here is browser-safe: pure logic + types,
 * no node builtins, no fs, no network.
 *
 * Server-side surfaces (chat streaming, store reads) live behind
 * src/server's barrel instead — the import law (eslint.config.mjs):
 *
 *   components/**  →  "@/src/core"        (this barrel, ONLY)
 *   app/**         →  "@/src/core" + "@/src/server"
 *
 */

export * from "./contracts.ts";
export * from "./ports.ts";

// The event bus (push architecture, 2026-10-02): vocabulary + emit/subscribe
// for every layer; the browser shell consumes the types + the runtime names
// through this barrel (shell law: pure core via @/src/core only).
export * from "./events.ts";
export * from "./pace.ts";
export * from "./pending.ts";
export * from "./prompt-segments.ts";
export * from "./sketch.ts";
export * from "./svg-sanitize.ts";
export * from "./cover.ts";
export * from "./chat-replies.ts";
export * from "./asked-about.ts";
export * from "./chat-board.ts";
export * from "./attached-pdf.ts";
export * from "./chat-answers.ts";
export * from "./practice-widgets.ts";
export * from "./chat-analysis.ts";
export * from "./chat-lines.ts";
export * from "./chat-export.ts";
export * from "./app-content.ts";
// answer-presentation is not re-exported here: it pulls the Markdown parsers (about 250 KB), and a client component that imports this barrel would ship them on every route. Import them from "./tutor.ts" (client: "@/src/core/tutor").
export * from "./chat-messages.ts";
export * from "./model-context.ts";
export * from "./compaction.ts";
export * from "./input-events.ts";
// Wave D (owner-approved 2026-09-26): the client view model — the grouping
// canon (one continuous assistant document, step separators) ported from
// the deleted server projection to the client side. Pure, browser-safe.
export * from "./view.ts";
export * from "./prices.ts";
export * from "./context-usage.ts";
export * from "./usage-report.ts";
export { SUBSCRIPTIONS } from "./contracts/subscriptions.ts";
export type { SubscriptionId, SubscriptionLogin, SubscriptionStatus } from "./contracts/subscriptions.ts";
export * from "./fuzzy.ts";
// settings.ts + settings-resolution.ts (settings-storage wave, 2026-09-19):
// the user-settings record's shape/sanitizer (pure) and its fully-resolved
// view. Browser-safe — the Wave-4 panel imports these directly.
export * from "./settings.ts";
export * from "./settings-resolution.ts";
export * from "./search.ts"; // search port (search wave, 2026-09-20)
export * from "./session-find.ts";
// auth-keys.ts (auth-keys wave, 2026-09-19): the curated key catalog +
// shape rules + masking — pure, browser-safe (the auth page binds to the
// /api/keys routes built on it).
export * from "./auth-keys.ts";
// keyboard.ts: the shortcut registry + binding normalization (pure, browser-safe).
export * from "./keyboard.ts";
// session-markdown.ts (2026-09-27 engine; first consumer 2026-10-06): the
// ONE session→markdown formatter — the extractor's view and the user-facing
// export share it. Pure, browser-safe.
export * from "./session-markdown.ts";
// Lanna: target languages + answer comparison, the FSRS scheduler,
// and the cloze review model (all pure, browser-safe).
export * from "./language.ts";
export * from "./cheers.ts";
export * from "./language-guard.ts";
export * from "./course.ts";
export * from "./variants.ts";
export * from "./fsrs.ts";
export * from "./review.ts";
export * from "./accent-keys.ts";
export * from "./lesson.ts";
export * from "./lesson-mastery.ts";
export * from "./lesson-words.ts";
export * from "./verb-pattern.ts";
export * from "./reference-pages.ts";
export * from "./grammar.ts";
export * from "./course-grammar.ts";
export * from "./form-cells.ts";
export * from "./form-slip.ts";
export * from "./review-miss.ts";
export * from "./miss-note.ts";
export * from "./first-try.ts";
export * from "./word-clusters.ts";
export * from "./pairs.ts";
export * from "./sounds.ts";
export * from "./curriculum.ts";
export * from "./return-ramp.ts";
export * from "./carry-over.ts";
export * from "./chapter-stories.ts";
export * from "./clip-trim.ts";
export * from "./color-words.ts";
export * from "./word-pictures.ts";
export * from "./word-card.ts";
export * from "./help-ladder.ts";
export * from "./after-plan.ts";
export * from "./notes.ts";
export * from "./outside.ts";
export * from "./day-plan.ts";
export * from "./arc.ts";
export * from "./exam.ts";
export * from "./onboarding.ts";
export * from "./placement-ladder.ts";
export * from "./weak-spots.ts";
export * from "./mixups.ts";
export * from "./mistakes.ts";
export * from "./listen-analysis.ts";
export * from "./listen-guide.ts";
export * from "./ai-status.ts";
export * from "./personal.ts";
export * from "./vocab-probe.ts";
export * from "./word-estimate.ts";
export * from "./unit-bridges.ts";
export * from "./reading.ts";
export * from "./listen.ts";
export * from "./active-time.ts";
export * from "./strands.ts";
export * from "./trajectory.ts";
export * from "./speak-script.ts";
export * from "./speak.ts";
export * from "./fluency.ts";
export * from "./sources.ts";
export * from "./credits.ts";
export * from "./translation-engine.ts";
export * from "./saved-phrases.ts";
export * from "./cheatsheets.ts";
export * from "./sheet-listen.ts";
export * from "./word-search.ts";
export * from "./pronounce.ts";
export * from "./phonology.ts";
export * from "./sound-notes.ts";
export * from "./rhythm.ts";
export * from "./watch.ts";
export * from "./writing.ts";
export * from "./hard-words.ts";
export * from "./watch-sentences.ts";
export * from "./discover.ts";
export * from "./fragments.ts";
export * from "./ttl-memo.ts";
export * from "./watch-reps.ts";
export * from "./watch-sections.ts";
export * from "./watch-prep.ts";
export * from "./target-ladder.ts";
export * from "./catch-mistake.ts";
export * from "./milestones.ts";
export * from "./dated-scene.ts";
export * from "./stamps.ts";
export * from "./plan.ts";
export * from "./storage.ts";
export * from "./backup.ts";
export * from "./daylog.ts";
export * from "./rules-map.ts";
export * from "./line.ts";
export * from "./reminders.ts";
export * from "./alarm.ts";
export * from "./notification-log.ts";
export * from "./stage.ts";
export * from "./self-talk.ts";
export * from "./speech-flow.ts";
export * from "./freestyle.ts";
export * from "./islands.ts";
export * from "./live.ts";
export * from "./fillers.ts";
export * from "./rescue.ts";
export * from "./speech-metrics.ts";
export * from "./speaking-trends.ts";
export * from "./time-ago.ts";
export * from "./common-words.ts";
export * from "./voice-usage.ts";
