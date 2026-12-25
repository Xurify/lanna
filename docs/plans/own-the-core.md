# Own the core

Lanna began as a fork of LearnHarness 0.3.8 (Amos Blomqvist, AGPL-3.0-only). Between 2026-11-16 and 2026-12-25 its code was replaced with Lanna's own, part by part. The plan is finished; this page keeps the measurement, what was decided, and what is left.

## Where it stands

| | Before the plan | Before the last round | Now |
| --- | ---: | ---: | ---: |
| Lines git still blames on LearnHarness | 26.4% | 8.63% (22,080 of 255,712) | **0.65%** (1,529 of 235,391) |
| The same, also following copied and moved lines (`-C -C`) | not measured | 10.04% (25,684) | **1.80%** (4,226) |

The remaining lines are imports, closing braces, and short type members such as `text?: string;`, spread over about 90 files. They sit inside code that was rewritten around them. Reformatting them would lower the number and change nothing, so the plan stops here.

Lanna stays under AGPL-3.0, and the README credits LearnHarness. A low share is not a license change: that needs a lawyer or the original author's agreement, not a line count.

## How the share is measured

```
git blame -w -M --ignore-revs-file <revs> 3dc88472..HEAD -- <file>
```

- `3dc88472` ("chore: prepare 0.3.8") is the last LearnHarness commit. Every line blamed on it or earlier counts as upstream.
- `<revs>` lists the commits that only reformat or rename (`e90ca38a`, `a2f6de25`, `7a3a614c`), so a reformatted line keeps its real author.
- Counted: `.ts .tsx .cjs .mjs .js .css .py` under `src/ app/ components/ electron/ lib/ cli/ scripts/ tests/` and the root config files. Test fixtures are not counted.
- Without `-C`, a line moved to a new file counts as new. The stricter row adds `-C -C`, which finds such lines again. It also counts lines that only look alike, such as a common import.

## What each step did

1. **Deleted what nobody used**: the browser-service helper, Chrome lookup, and the documents that described LearnHarness. 26.3%.
2. **Subscriptions on pi-ai**: ChatGPT, GitHub Copilot and Grok sign in through the library, behind Lanna's own credential store. 23.1%.
3. **The tutor chat, designed for a language learner**: one chat screen, one session model, and Write ([quiet-writing.md](../research/quiet-writing.md)). 14.9%.
4. **The agent runtime, smaller**: every tool the tutor has is Lanna's own. `grade` also records a slip in a free message, and the language check and grammar reference work for the active language.
5. **Settings and the desktop shell** around the two model slots, Cheap and Strong.
6. **Fixtures and documents**: recorded Lanna chats in place of the LearnHarness demos.

After step 6, functions that nothing called were removed together with the tests that kept them.

## Decided

- The tutor reads only the PDFs and images the learner sends. It cannot browse the learner's files.
- There is no "teach" session with a plan tree. The placement follow-up is an Ask chat.
- `research` and `pdf` run inside the reply. Long work (preparing a video, adding a language, writing a story) is a task in `src/server/tasks.ts`.
- `grade` feeds Mistakes. There is no second tool for noting a mistake.
- Strong answers in Ask, Cheap does everything else, and Pictures and PDFs may name a third model when neither can see images.
- Settings has no prompt editor, chat length limit, background color or reading font. Tool switches, search-engine picker, Day, Night and System, text size, and the transcription engine stay.
