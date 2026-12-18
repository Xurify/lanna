<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Rules in short

- **Branch names**: every branch must match `<type>/<kebab-case-slug>` (`feat|fix|refactor|docs|chore|test|perf|style|ci|build`), never generated prefixes (`t3/`, `freebuff/`, `claude/`, `codex/`). If a worktree starts on a generated name, rename it (`git branch -m <type>/<slug>`) before pushing or opening a PR. Enforced by `bun run branch:check`, `.githooks/pre-push`, `scripts/worktree.ts`, and `scripts/pr-attach.mjs` (W2 in `CLAUDE.md`).
- **Comments**: Code explains itself; name things until it does. A comment is allowed only for something outside this repo (browser, framework, library, platform, third-party API, spec, or where an external number comes from). Full rule under **Code style → Comments** below.
- **Pull requests**: every PR description MUST show the changed thing with images/screenshots before asking for a review (Day and Night screenshots attached via `gh pr create/edit --attach`). Include: what changes for the learner, Day and Night screenshots, how to try it, commit-pinned links to the code, what was and was not checked. Template `.github/pull_request_template.md`, rule W5, steps in the `pr-description` skill. Never open or hand back a PR without embedded screenshots of the change.

# Code style

## Comments

Code explains itself: names, types, small functions and tests carry the meaning. When a line seems to need a comment, rename it, extract a named function or constant, or pin the behavior in a test.

A comment is allowed only for something outside this repo that the code cannot show:

- a browser, framework, library or platform behavior ("Safari fires blur before click", "ESM evaluates static imports first");
- a third-party API's behavior or limit;
- a spec the code follows (WCAG, BCP 47, HTTP, FSRS);
- where an external number comes from (a standard, a study, a measurement), with its source.

Not allowed:

- restating what the code does, or naming the element ("// the rating row");
- docblocks on this repo's own functions, types, fields, routes or test files;
- the product reason for a choice, the owner's words, dates or history ("was X before", "since PR #12"): those go in the pull request's description and the commit message;
- commented-out code and TODOs: delete the code; say what was deferred in the pull request's description.

Code you add or change follows this rule. An older comment goes when the code around it is next changed.

# Execution & efficiency

- **Act decisively (W1 in `CLAUDE.md`)**: Make reasonable assumptions and carry out the task end to end instead of stalling for confirmation on clear choices. Ask a concise question only when a missing user decision would materially change the result or an ambiguity is genuinely unsafe to guess. Lock the stop condition, product rules, review cap, and merge policy before starting a multi-PR autonomous run, and never pause with checkable items still open.
- **Fast inner-loop checks**: Run `bun run typecheck:fast` (`tsgo --noEmit`, ~2s vs ~22s for `tsc`) and `bun run test:changed` (or `bun scripts/test.ts <file>`, ~1–2s) during edit loops. Run full `bun run typecheck`, `bun run lint`, `bun run fmt:check`, and `npm test` once before commit/PR.
- **Test coverage before PR**: Extract non-trivial component/wiring branch logic into tested pure helpers, cover both sides of new branches plus null/empty/rollover edges, test call-through wiring (A→B) through A rather than only B, and verify test titles/assertions match the exact source thresholds.
- **Deterministic gates over LLM swarms**: Use the model to invent and deterministic code (`bun run audit:content`, `bun run story:brief`, `bun run story:gaps`, `npm run typecheck`, `npm run lint`, `npm run fmt:check`, `bun scripts/test.ts`) to enforce. Run `bun run audit:content` on every PR touching stories, courses, lessons, or word pictures (falls back to offline Russian/Estonian fixture lexicons when `data/languages` is absent; pass `--data-dir <path>` to include full lexicons). Write stories via the 2-step flow (`bun run story:brief` -> draft JSON -> `bun run story:gaps` -> fill missing glosses in one edit) instead of 100-turn exploratory loops.
- **Self-verifying repo gates**: Run `bun run check:paths` after any filesystem/worktree/temp-dir change (guards cross-drive Windows `path.relative` traps), `bun run verify:desktop` after any `electron/` or `electron-builder.yml` edit (add `:boot` after `bun run build` for packaged Electron cold boot), `bun run check:bundle` after `bun run build` when changing client components or dependencies (enforces per-route client JS budgets), `bun run seed:watch` (auto-run by `--seed`) for offline YouTube/TikTok/error/Discover Watch verification in `LANNA_DATA_DIR`, and `bun run verify:routes` (or `--check-layout` on `verify-ui.mjs`) to catch 390 px overflow, cramped `.q-field` inputs, broken images, and mobile dead-ends.
- **Reusable sandbox and UI checks**: Run UI verification and screenshots through `bun run sandbox:run -- --seed -- node scripts/verify-ui.mjs {URL} <dir> ... --check-icons` (add `--copy-languages` and `--languages slovak,russian,estonian` when changing lessons or stories, `--expand-chapters` on `/curriculum`, `--reset-between-shots` for stateful walks, or `--prod` against an existing build). Never leave orphaned sandboxes, write unbounded sleep loops, or invent throwaway inline Python scripts for recurring chores. For quick standalone DOM/CLS checks, `node C:/Users/Stream/.claude/scripts/pw-check.mjs <url> [--mobile] [--dark] [--shot out.jpg]` also works without install.
- **Council and review caps**: Keep council reviews lean (two frontier models such as Gemini and Opus, max 2 rounds). Skip round 2 when round 1 scores >= 8.5 with only trivial fixes. Cache provider quota exhaustion for the thread instead of retrying exhausted models. Check `CLAUDE.md` product principles P1–P9 before coding UX changes.
- **Delegation**: Work solo by default. For independent work, use at most two delegates total per user task, including reviewers and replacements. The limit spans all rounds, providers and PRs. Only the user can raise it. Delegates work solo. Give each a narrow scope and disjoint files to edit. Batch related changes into cohesive PRs.
- **Model routing**: Never use Claude Sonnet. Reserve frontier models for architecture, code review and prose quality. For delegated mechanical edits, test boilerplate, PR assembly or first-pass image naming, use Haiku (High / Extra High effort) or Gemini Flash.
- **Verified edits and PR hygiene**: Assert non-zero matches and check `git diff --stat` before claiming a scripted edit landed. Generate PR counts from script output (`bun run audit:content --json`) instead of typing them by hand, and use `bun run pr:attach -- create|edit ...` so every local screenshot resolves with zero broken `./` links.
- **App versions**: never bump `package.json`'s version except in a release commit that goes to `main`. The next version is above the latest published GitHub Release (`gh release view --json tagName`), not above what `main` says. Rules and checks: `docs/desktop-release.md` → **Version numbers**. To put a build on this PC, use `bun run desktop:install`. To release, use `bun run release:publish`.
- **Verify callers before deleting**: Search the whole repo (including `scripts/`, `electron/`, `.github/`, `tests/`) before removing exports, routes, or dependencies.

# Design: no AI slop

Before you design or restyle any screen, component, page or artifact, read `.claude/skills/anti-slop-design/SKILL.md` (Claude Code loads it as the `anti-slop-design` skill). It lists the tells that make a UI look machine-made and what Lanna does instead. In short:

- No gradients, glows, colored shadows, glassmorphism, or thick colored top/left card borders.
- No Inter-everywhere, no italic-serif accent word, no all-caps labels. Bricolage Grotesque for the chrome, Source Sans 3 for prose.
- No lavender/purple accent. One action color (`--lanna-sun`); the trail colors belong to the strands only.
- No centered hero with a badge, no rows of identical icon cards, no stat banners or "1, 2, 3" steps for decoration, no emoji navigation.
- No stock shadcn/ui look: restyle radius, color and shadow to the app's tokens.
- One layout primitive per screen, one bold choice per screen, body text that passes WCAG AA in both themes.
- Use the shared form dialog in `components/ui/form-dialog.tsx` and the spacing rules in `CLAUDE.md`. Run `--check-layout` with dialogs open and persistent controls active. At 320, 390 and 1280 px verify the last row stays reachable, actions fit and segmented labels stay on one line.

Run the skill's diff checks before you call a UI change done, and write any new visual rule that later screens must follow into `CLAUDE.md` in the same PR.

Before you write or change any grammar rule, example form, table row or grammar claim (in the app, on slovak.wiki or in chat), read `.claude/skills/grammar-explanations/SKILL.md` (the `grammar-explanations` skill): every form is sourced, the whole paradigm is covered, a rule is stated with its exceptions, every example names its case, and no word is used that the learner was not given.

Before you draw or change a picture that explains something (a case sketch, a lesson figure, a story cover in Read), read `.claude/skills/ink-drawing/SKILL.md` (the `ink-drawing` skill): the pen look, the kit, the checks that a picture means one thing, and how to look at it.

> **AGENTS.md size budget:** Keep this file under 16 KB. Move any new multi-paragraph reference guide into `docs/agents/<topic>.md` with a one-line trigger link here.

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
