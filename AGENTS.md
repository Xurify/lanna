<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# How to work on Lanna

Read [CLAUDE.md](CLAUDE.md) too: product principles (P1 to P9), owner rules (W1 to W7) and interface rules. This file covers code, checks and tools. Each rule is written once.

## Code style

Full names, no shorthand. Small functions. One way to do a thing: look for the helper before you write one.

### Comments

Code explains itself: when a line seems to need a comment, rename it, extract a named function or constant, or pin the behavior in a test. A comment is allowed only for something outside this repo that the code cannot show:

- how a browser, framework, library, platform or third-party API behaves;
- a spec the code follows (WCAG, BCP 47, HTTP, FSRS);
- where an external number comes from, with its source.

Never: a restatement of the code, a docblock on this repo's own functions, types, routes or tests, the product reason, the owner's words, dates or history (those go in the pull request and the commit message), commented-out code, a TODO. An older comment goes when the code around it changes.

## Checks

- While editing: `bun run typecheck:fast` and `bun run test:changed`. Before a commit, once: `bun run typecheck`, `bun run lint`, `bun run fmt:check`, `npm test`.
- Let code enforce and the model invent. Which command goes with which change, screenshots, stories and what a test must cover: [docs/agents/checks.md](docs/agents/checks.md).
- Test with `NODE_ENV=test` and `LANNA_DATA_DIR` set to a scratch folder, never the real profile.
- Search the whole repo (`scripts/`, `electron/`, `.github/`, `tests/` too) before you remove an export, a route or a dependency.
- Assert that a scripted edit matched something, and read `git diff --stat`, before you say it landed. Counts in a pull request come from a script's output.

## Models and helpers

- Work solo by default. At most two delegates per user task, counting reviewers, replacements, every round, provider and pull request; only the user raises it. Delegates work solo, on a narrow task with their own files.
- **Never use Claude Sonnet.** Haiku (High or Extra high) or Gemini Flash for mechanical work; frontier models for architecture, code review and prose.
- A council is two models and at most two rounds, inside that budget. Skip round two when round one scores 8.5 or better with trivial fixes. A provider that is out of quota stays out for the thread.
- Before a run over several pull requests, settle the stop condition, review cap and merge policy. Do not pause with checkable items open.

## Versions and releases

Never bump the version in `package.json` except in a release commit to `main`. The next version is above the latest published release (`gh release view --json tagName`), whatever `main` says: [docs/desktop-release.md](docs/desktop-release.md), **Version numbers**. `bun run desktop:install` puts a build on this PC; `bun run release:publish` releases.

## Read the skill first

| Before you | Read `.claude/skills/` |
| --- | --- |
| design or restyle anything on a screen; run its diff checks before you call it done | `anti-slop-design/SKILL.md` |
| write or change a grammar rule, form, table or claim, in the app or in chat | `grammar-explanations/SKILL.md` |
| draw or change a picture that explains something, or a story cover | `ink-drawing/SKILL.md` |
| open or edit a pull request | `pr-description/SKILL.md` |

> **Size budget:** `AGENTS.md` and `CLAUDE.md` together stay under 16 KB. A longer guide goes in `docs/agents/<topic>.md` with one line here.

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
