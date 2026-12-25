# Lanna

Lanna is a local-first language studio for one learner: it plans the day, asks for the answer before it helps, and keeps what it learns on the learner's own computer. Read these before you change anything:

1. This file, then [AGENTS.md](AGENTS.md): code style, checks, models, releases.
2. [docs/learner.md](docs/learner.md): what the app assumes about its learners and what makes them drop off.
3. [docs/research/README.md](docs/research/README.md): the evidence behind every task.
4. [docs/corpus.md](docs/corpus.md): where generated data lives and the rules for adding more.
5. [README.md](README.md): how to run it, the keys and commands, and the limits worth knowing.

There is no decisions file and no changelog. Why something was built, and what was and was not checked, goes in the pull request and the commit message. A rule the owner sets for every future change goes here. An id such as E38 in an older note points to `git show 5ff5eb25:docs/DECISIONS.md`.

## Product principles

- **P1. Effective, not a clone.** Every task starts from a research note and the learner's own evidence (lesson log, chats), not from what another app does. Gamification stays where it costs nothing (XP, streaks), never where it changes what is practiced.
- **P2. Four strands.** Nation's meaning-focused input, meaning-focused output, language-focused learning and fluency, about a quarter of the time each. The daily plan has one task per strand before any second drill. Input stays easy (93% to 98% known words); difficulty lives in output and study.
- **P3. Desirable difficulty.** Every rep is retrieval first. Help is graded, visible and priced in XP or rating, never free. Recognition only to meet a form; production to prove it. Difficulty rises with mastery.
- **P4. Meet a form in a sentence before being tested on it.** A new unit's first lesson opens with "What does it mean?" reps before any production.
- **P5. Answer first, reasoning optional.** One tap or one number key answers; confidence and thinking sit behind "Explain my reasoning". Show evidence, not a verdict.
- **P6. Bridges from every language the learner knows**, best-known first, one line each, never a lesson in that language.
- **P7. Measure cheaply, spend the model on the edge.** No model call where code can decide. The Cheap slot for everything but the tutor; the Strong slot only for the few Socratic questions at the edge.
- **P8. Honest numbers.** Estimates say what they assume. Never overstate dictionary accuracy.
- **P9. Time counts while you practice.** A task counts active time per activity, with gaps capped at 90 seconds, and says what it assumed.

## Owner rules

- **W1. Take over, do not ask.** Pick the recommended option, build it, verify it in the running app, send one short report with screenshots. Ask only when a missing decision would materially change the result or a guess is unsafe.
- **W2. The owner merges.** Name a branch `<type>/<kebab-case-slug>` (`feat|fix|refactor|docs|chore|test|perf|style|ci|build`), never a generated name (`t3/`, `freebuff/`, `claude/`, `codex/`, a bare hash); rename one with `git branch -m` before you push. Hooks and `bun run branch:check` enforce it. Any change to a tracked file the owner asked for ends, in the same turn, with the branch pushed, the pull request open and the owner assigned. Then stop; merge only when told. Never end on "Should I open a PR?". Never delete a remote branch an open pull request uses; after a rename, check that the pull request points at the right commit.
- **W3. Deploying to the PC** is a `git fetch` and a checkout of the branch on a clean tree; the dev server reloads. CI (`quality`, and `Standalone` on macOS, Windows and Linux) must be green.
- **W4. Research notes live in `docs/research/`** with their sources, and its index is updated in the same pull request.
- **W5. A pull request shows the change before it asks for a review.** It follows `.github/pull_request_template.md`: what changes for the learner, Day and Night screenshots at 1280 and 390 px of everything a learner sees differently (`bun run pr:attach -- create|edit ...`, no broken `./` links), how to try it, commit-pinned links to the code, what was and was not checked. No visible change, no screenshots section.
- **W6. Spend tokens like money.** Code checks before a model does. Capture the whole theme, width and language matrix in one sandbox. Measure a speedup; do not promise one.
- **W7. Find the why.** Trace each repeating failure (a wrong answer in an eval, a failing test, a bug) to its cause (what the model read, what a tool told it, which prompt line allowed it) and fix the source, not only the symptom.
- **Keys stay out of chat.** A key is entered in Settings or `.env.local`, never pasted into a conversation.

## Building a task

- Build the smallest complete learner task. No adjacent drills, rewards, automation or tooling it does not need.
- Cache every model and speech output in `data/` before calling an API.
- Write grammar words in full (accusative, not acc.).
- A keydown handler on a typing field that calls `preventDefault()` lets a dead key and IME composition through (`belongsToLayoutAccent`, `src/core/accent-keys.ts`), or it cancels the accent the learner's keyboard is typing.

## Interface

Before any change on a screen read [docs/agents/interface.md](docs/agents/interface.md): the shared parts, dialogs, touch, icons, color, word pictures and chat widgets. Always:

- Custom controls, no native widgets, no layout shift. Colors come from the tokens, readable (WCAG AA) in Day and Night.
- One action color, teal. No gradients, glows, glass, thick colored card edges, purple, all-caps labels, emoji navigation, robots, sparkles or stock shadcn look. Geist for the app, Fira Sans for reading, JetBrains Mono for code.
- One layout per screen and one bold choice. No rows of identical icon cards, stat banners or decorative "1, 2, 3" steps.
- Buttons are 36 px high on every device with a 44 px tap area (`q-hit`). Text beside an icon is a `CapLabel`. Dialogs are `Modal` or `FormDialog`, page titles `q-title`, dates `dateWords`.
- A learner never sees a raw model id, thinking level or error code. A new provider brings its own mark.
- Check 320, 390 and 1280 px: the last row is reachable, actions fit, segmented labels stay on one line.
