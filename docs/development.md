# Working on the code

What Lanna is for and the rules for changing it are in [CLAUDE.md](../CLAUDE.md), [AGENTS.md](../AGENTS.md) and [learner.md](learner.md). This page is how to run it, how it is laid out and how to check a change.

Most of Lanna is ordinary code: the curriculum, lessons, spaced review, reading, listening and the daily plan never call a model to decide something code can decide. The tutor in Ask, and a few checks at the edge of what code can judge, do.

## Run it

```bash
bun install           # once; npm install works too
bun run dev           # http://localhost:3010, with your own data
bun run dev:sandbox   # a throwaway copy; add -- --seed for a demo week
bun run build         # the production build
bun run desktop:dev   # the desktop window over the dev server
```

`electron/` loads once, when the window opens. After changing it, close the window and run `desktop:dev` again; a window still running old code has no answer for a newer call.

Keys go in Settings → API keys, or in `.env.local` under the provider's usual name (`ANTHROPIC_API_KEY`, `OPENROUTER_API_KEY`, `DEEPGRAM_API_KEY`; the whole list is in `src/core/key-catalog.ts`). A key saved in Settings lives in `auth.json`, readable only by your account and never tracked by git. Which model answers is a setting, never an environment variable.

A ChatGPT, GitHub Copilot or Grok plan can stand in for a key (`src/agent/subscriptions.ts`). ChatGPT's sign-in returns to port 1455 on the machine that runs Lanna, so finish it in a browser there, or paste the code it shows. Copilot and Grok show a code to enter on their site. Signing in is off while `LANNA_PUBLIC_HOST` is set.

## Where things are

```
app/          pages and API routes: read the request, call src/server, answer
components/   the interface
curriculum/   word lists, units and stories, one folder per language
src/core/     rules with no I/O: units, grading, review, plans, prices
src/server/   requests, the chat turn (turn/), background tasks, language data
src/agent/    the tutor: prompts, tools, models, the PDF reader
src/store/    files on disk, one module per kind of record
electron/     the desktop window, which starts the same server
scripts/      builds, data generation, checks, screenshots
data/         your records; never in git
```

`eslint.config.mjs` holds the layers apart. The interface imports `@/src/core` and nothing deeper. Core imports no other layer. The agent never imports the server or the store: `src/server/turn/agent.ts` hands it what it needs.

A learner's records are plain JSON and JSONL files, one folder per language, and you can open them. `LANNA_DATA_DIR` moves the whole folder, which is how the desktop app and every test keep away from yours. A chat written by a newer version of Lanna is refused, not rewritten.

Long chats, their notes and their prices are in [compaction-accounting.md](compaction-accounting.md).

## Look at a change without touching your data

Never open your own profile to try something out. `bun run dev:sandbox` starts Lanna on a free port, with a new temporary folder and no keys, so nothing can cost money. To run one command against a sandbox and close it again:

```bash
bun run sandbox:run -- --seed -- node scripts/verify-ui.mjs {URL} shots today=/ --check-icons --check-layout
```

Next allows one dev server per checkout. If yours is running, make a second checkout with `bun run worktree`.

## Check a change

| Command | What it answers |
| --- | --- |
| `bun run typecheck:fast` | Does it compile? Use it while you work. |
| `bun run verify:agent` | Types, lint, format, content and the tests your change touches |
| `bun run verify:all` and `bun run test` | The same for everything, before a pull request |
| `bun run verify:routes` | Does every main page render, with icons and layout in place? |
| `bun run verify:desktop` | Do the desktop window and the server still fit together? |
| `node scripts/perf-check.mjs` | How long clicks, page loads and requests take, on a production build |
| `node scripts/instant-check.mjs` | Is the next page on screen before the server answers? |

Measure speed on a production build with the heavy profile the script makes. The server reads files on one thread, so re-reading a file that only grows holds up every request behind it, and a demo week is too small to show that.

Tests run with no model and no network. A scripted provider plays the tutor (`tests/helpers/scripted-tutor.ts`), and each file that writes gets a folder of its own (`tests/helpers/scratch-home.ts`). Write a test from what the learner or a caller would notice, in `tests/`, named after the behavior.

Building an installer and publishing a release: [desktop-release.md](desktop-release.md). Running Lanna on a server: [server.md](server.md).
