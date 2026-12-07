# Working on Lanna

Lanna is a local-first, agent-assisted language learning harness. Read these before changing anything:

1. This file: the product principles (P) and working rules (W) below.
2. [docs/learner.md](docs/learner.md): what the app assumes about its learners and what makes them drop off.
3. [docs/research/README.md](docs/research/README.md): the evidence behind every task. New research goes there.
4. [docs/corpus.md](docs/corpus.md): where generated data lives and the rules for adding more.
5. [README.md](README.md): how to run it, the keys and commands, and the limits worth knowing.

There is no decisions file and no changelog. Why something was built, what was checked and what is not verified yet goes in the pull request's description and the commit message. A rule the owner sets that every future change must follow goes in this file. An id such as E38 in an older comment or note points to `docs/DECISIONS.md` in git history: `git show 5ff5eb25:docs/DECISIONS.md`.

## Product principles

- **P1. Effective, not a clone.** Every task starts from a research note in `docs/research/` and from the learner's own evidence (lesson log, chats), not from what another app does. Gamification stays where it costs nothing (XP, streaks), never where it changes what is practiced.
- **P2. Four strands.** Nation's meaning-focused input, meaning-focused output, language-focused learning and fluency, about a quarter of the time each. The daily plan keeps one task per strand before any second drill. Input stays easy at the word level (93% to 98% known words); difficulty lives in output and study.
- **P3. Desirable difficulty.** Every rep is retrieval first. Help is graded, visible and priced in XP or rating, never free. Recognition only to meet a form; production to prove it. Difficulty rises with mastery.
- **P4. Meet a form in a sentence before being tested on it.** A new unit's first lesson opens with "What does it mean?" reps before any production.
- **P5. Answer first, reasoning optional.** One tap or one number key answers; confidence and thinking sit behind "Explain my reasoning". Show evidence, not a verdict.
- **P6. Bridges from every language the learner knows**, best-known first, one line each, never a lesson in that language.
- **P7. Measure cheaply, spend the model on the edge.** No model call where code can decide; the Cheap slot for everything but Learn; the Strong slot only for the few Socratic questions at the edge.
- **P8. Honest numbers.** Estimates say what they assume. Never overstate dictionary accuracy.
- **P9. Time counts while you practice.** A task counts active time per activity, capped gaps of 90 seconds, and says what it assumed.

## Working rules

- **W1. Take over, do not ask.** Pick the recommended option, build it, verify it in the running app, then send one short report with screenshots. Ask only when a missing user decision would materially change the result.
- **W2. Descriptive branch names; the owner merges.** Name branches `<type>/<kebab-case-slug>` (`feat/`, `fix/`, `refactor/`, `docs/`, `chore/`, `test/`, `perf/`, `style/`, `ci/`, `build/`), never generated names (`t3/`, `freebuff/`, `claude/`, `codex/`, bare hashes). If a worktree opens on a generated branch, rename it (`git branch -m feat/<slug>`) before pushing or opening a PR. Enforced by `bun run branch:check`, `.githooks/pre-push`, `scripts/worktree.ts`, and `scripts/pr-attach.mjs`. Open the PR, assign the owner, and stop, unless the owner says to merge.
  Any change to tracked files the owner asked for (a fix, a feature, a docs or rules edit) ends with the branch pushed and the PR open in the same turn. Never end on "Should I open a PR?"; skip the PR only when the owner says not to, or the work changed no tracked file (a question, an investigation).
  Never delete a remote ref used by an open PR. After a branch rename, verify the PR is open and points at the intended head SHA; pushing a new name does not retarget an existing PR.
- **W3. Deploying to the PC.** The dev server hot-reloads, so a deploy is a `git fetch` plus checkout of the PR branch on a clean tree. GitHub Actions never runs on this repo, so red CI there is not a code failure.
- **W4. Research notes live in the repo**, in `docs/research/` with their sources, and the index in `docs/research/README.md` is updated in the same PR.
- **W5. A pull request shows the change before it asks for a review.** The description follows `.github/pull_request_template.md`: what changes for the learner, screenshots of every learner-facing change in Day and Night at 1280 and 390 px attached via `bun run pr:attach -- create|edit ...` (or `gh pr create/edit --attach` followed by a body check), how to try it, commit-pinned links to the changed code, and what was and was not checked. Capture screenshots and check icon alignment in one command with `bun run sandbox:run -- --seed -- node scripts/verify-ui.mjs {URL} <dir> ... --check-icons`. The steps are the `pr-description` skill.
- **W6. Token & model discipline.** Use the model to invent, and deterministic code (`bun run typecheck:fast` in the inner loop, `bun run audit:content`, `npm run typecheck`, `npm run lint`, `npm run fmt:check`, `npm test` before commit) to enforce — never burn multi-turn LLM critic swarms on checks a script or test can verify in milliseconds. For delegated coding/mechanical edits and hill-climbing against test suites, use Haiku (High/Extra High effort) or Gemini Flash; **never use Claude Sonnet**. Keep council reviews to two models and max two rounds (skip round 2 when round 1 scores >= 8.5 with only trivial fixes). Verify all callers across the repo before deleting exports, routes, or dependencies.
  Capture the full theme/width/language matrix and check icons in one sandbox (`scripts/sandbox-run.ts` + `scripts/verify-ui.mjs`). Use readiness selectors, not fixed sleeps or per-character typing delays. Measure speedups; do not promise an unmeasured percentage.
- **W7. Find the why.** A failure (a wrong answer in an eval, a failing test, a bug) is not reported as a count alone: trace each repeating one to its cause (what the model read or skipped, what a tool or the data told it, which prompt line licensed it) and fix the source, not only the symptom. Owner rule, 2026-11-29.
- **Keys stay out of chat.** A key is entered in Settings or `.env.local`, never pasted into a conversation.

## Engineering rules

Every task is retrieval-first with graded, priced help; cache every model or TTS output to `data/` before calling an API; custom UI with no native widgets and no layout shift; full grammar words (accusative, not acc.); test with `NODE_ENV=test` and `LANNA_DATA_DIR` set to a scratch folder, never the real profile. Run `npm run typecheck`, `npm run lint` (`oxlint` + `eslint`), `npm run fmt:check` (`oxfmt`), and `npm test` before calling work done. A keydown handler on a typing field that calls `preventDefault()` lets a dead key (`key: "Dead"`) and IME composition through (`belongsToLayoutAccent`, `src/core/accent-keys.ts`): preventing them cancels the accent the learner's own keyboard layout is typing.

- **Typed fields**: never ship an unpadded input. Use `Input` or `Textarea` from `components/ui`, with a visible label. Bare `.q-field` inputs and textareas have safe padding and a 44 px minimum height; overrides must retain readable padding and a touch-sized target. Check computed padding at desktop and phone widths.
- **Feature scope**: build the smallest complete learner task. Do not add adjacent drills, rewards, automation, or workflow tooling unless the task needs them.

- **Story covers** are the one place with colour besides teal: ink scenes with loose watercolour washes in four low-chroma hues (`--q-wash-ochre`, `-rose`, `-sage`, `-sky`), one teal patch on the thing the story is about. The story writer picks the scene (`cover`); how a scene is drawn and reviewed is the `ink-drawing` skill, "Story covers".
- **Color words** are the second place: in a Colors unit the cue shows the color as a dab of paint (`PaintSwatch`, `--q-paint-*`, `src/core/color-words.ts`) in place of the English. Owner rule, 2026-11-23.

- **Icon beside text**: in a centered row, the text next to an icon sits in a `cap-center` label (`CapLabel` in `components/ui/cap-label.tsx`, or the class on an existing span), so the icon centers on the letters, not the line box. `Button` and the sidebar rows do this for you. A `cap-center` label never gets `truncate`; use `overflow-x-clip text-ellipsis whitespace-nowrap`. Run `node scripts/icon-align-check.mjs <sandbox url>` after any UI change with icons; it fails above 0.5 px. Owner rule, 2026-11-17.
- **Practice widgets in chat** (`public/declare/widgets/*.declare`): drawn with the `--q-*` palette the chat passes in live (never a hex of their own beyond the Day defaults in `kit.declare`), tiles shaped like `OptionTile`, Geist from `public/declare/fonts/`. A new drill is a fixed widget plus a data-only fence, its report built and checked in `src/core/practice-widgets.ts`.

- **Word pictures**: a vocabulary rep shows a picture in place of the English only through `pictureFor` (`src/core/word-pictures.ts`): paint for colors, ink scenes for weather (`components/lesson/weather-scene.tsx`), food and drink (`components/lesson/food-scene.tsx`), home (`components/lesson/home-scene.tsx`), nature (`components/lesson/nature-scene.tsx`), animals (`components/lesson/animal-scene.tsx`), the body (`components/lesson/body-scene.tsx`), transport (`components/lesson/transport-scene.tsx`) and clothes (`components/lesson/clothes-scene.tsx`), each set mapped only in its own units (`SCENE_SETS`). Within one unit a scene stands for one word only. A scene ships only after blind review scores it 4 of 5 or better with both reviewers naming the word; a word without one keeps the English: weather, sky, cold, warm, hot, umbrella; meat; categories (zelenina, ovocie), sugar, food in general, the meal words, sai and Estonian tee (its sentences mostly mean "do" or "way"); kitchen, bathroom and plate, flat, room, home (kodu), wall and floor; príroda (nature in general); head and leg, telo, throat and the illness words, station and airport, clothes in general. Render a set with `npx tsx scripts/word-picture-sheet.tsx <dir> <weather|food|home|nature|animal|body|transport|clothes> [scene,...]`.

- **Level labels**: thinking levels show in Title Case (Off, Minimal, Low, Medium, High, Extra high, Max) through `thinkingLabel` in `components/thinking-default.ts`. A raw level string is never printed to a learner. Owner rule, 2026-11-15.
- **Provider icons**: every provider or service added (a model provider, an API key in the catalog, a subscription) gets its own brand mark in `components/settings/provider-icons.tsx` in the same change, never the letter fallback. A brand color that disappears in Night follows `currentColor`. Owner rule, 2026-11-17.
- **Model names**: a model shows its catalog name and a provider's label through `components/model-names.ts`, never a raw id, in any picker, chip or dialog.
- **Comments**: Code explains itself; name things until it does. A comment is allowed only for something outside this repo (browser, framework, library, platform, third-party API, spec, or where an external number comes from). Full rule in [AGENTS.md](AGENTS.md) under **Code style → Comments**.
