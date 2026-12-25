# Checks and commands

`AGENTS.md` says when to check. This page says which command.

| After changing | Run |
| --- | --- |
| Anything, while editing | `bun run typecheck:fast`, then `bun run test:changed` or `bun scripts/test.ts <file>` |
| Anything, before a commit | `bun run typecheck`, `bun run lint`, `bun run fmt:check`, `npm test` |
| Stories, courses, lessons, word pictures | `bun run audit:content` (`--data-dir <path>` for the full dictionaries, `--json` for counts in a PR) |
| Files, worktrees, temporary folders | `bun run check:paths` (Windows `path.relative` between drives) |
| `electron/`, `electron-builder.yml` | `bun run verify:desktop`, and `verify:desktop:boot` after `bun run build` |
| Client components, dependencies | `bun run check:bundle` after `bun run build` (a budget of client code per page) |
| Any page | `bun run verify:routes`: overflow at 390 px, cramped fields, broken images, dead ends |
| A file under its lint count | `bun run lint:baseline` (`lint/outtrue-baseline.json` counts the older [Outtrue](https://github.com/jakubkrehel/outtrue) violations; new ones fail, and so does a file below its count) |

## Screens

One sandbox takes every screenshot and check:

```
bun run sandbox:run -- --seed -- node scripts/verify-ui.mjs {URL} <dir> name=/route ... --check-icons --check-layout
```

- `--copy-languages` and `--languages slovak,russian,estonian` for lessons and stories, `--expand-chapters` on `/curriculum`, `--reset-between-shots` for a walk that changes data, `--prod` against an existing build.
- `--seed` also runs `seed:watch`, so Media can be checked offline.
- Wait for a selector, not for a time. Leave no sandbox running, and write no throwaway script for a chore that comes back.
- One page, quickly: `node C:/Users/Stream/.claude/scripts/pw-check.mjs <url> [--mobile] [--dark] [--shot out.jpg]`.

## Stories

`bun run story:brief`, write the JSON, `bun run story:gaps`, then fill the missing glosses in one edit.

## Tests

Move branching logic out of a component into a tested function. Cover both sides of a new branch and the empty, null and rollover cases. Test a call from A to B through A. The title and the assertion name the same limit as the code.
