# Getting unstuck in a live talk

_Lanna, 2026-12-07. Branch `feat/live-talk-unstuck`. Code: `src/core/rescue.ts`, `src/server/rescue.ts`, `curriculum/<language>/rescue.json`, `components/speak/rescue-panel.tsx`, `components/speak/live-player.tsx`, `components/speak/session-report.tsx`, `src/server/speaking-analysis.ts`._

## The question

The learner asked: should a live talk give a few phrases to say when they get stuck, maybe as a separate practice mode, and how can it help them stop needing the phrases at all?

Before this change a live talk had three kinds of help. The tutor's prompt told it to offer a choice or the start of an answer when the learner went quiet. `prompt_repair` showed a hint, but only after a grammar slip. The filler kit (`curriculum/<language>/fillers.json`) covered words that buy time, rephrase, agree and react. Nothing covered the moment a word or a sentence will not come: how to ask for a word, how to describe a thing you have no word for, how to ask the tutor to repeat or slow down.

## Evidence

- **These moves can be taught, and naming them helps.** [Dörnyei (1995)](https://doi.org/10.2307/3587805) taught three communication strategies (topic avoidance and replacement, circumlocution, fillers and hesitation devices) to Hungarian secondary-school learners for six weeks. The trained group used the strategies more often and more fluently than the controls. [Nakatani (2005)](https://doi.org/10.1111/j.1540-4781.2005.00269.x) found that twelve weeks of awareness-raising (naming the strategy, then practising it in tasks) raised oral test scores. The gains came with more use of the strategies that keep a talk going: negotiating meaning and keeping it flowing. Both are already cited in [freestyle-fluency.md](freestyle-fluency.md).
- **The strategy, not a script.** In both studies the unit taught is the strategy (what to do when you are stuck), with model phrases as examples of it. A list of phrases to read out is what the learner said they do not want to depend on.
- **Support that fades.** Scaffolding in its first description ([Wood, Bruner & Ross 1976](https://doi.org/10.1111/j.1469-7610.1976.tb00381.x)) and in a later review of classroom studies ([van de Pol, Volman & Beishuizen 2010](https://doi.org/10.1007/s10648-010-9127-6)) is help matched to what the learner cannot yet do alone, then withdrawn as they can. The withdrawing is the "fading" that makes it scaffolding and not a crutch.
- **Help that stays turns into a cost.** The expertise reversal effect ([Kalyuga, Ayres, Chandler & Sweller 2003](https://doi.org/10.1207/S15326985EP3801_4)): guidance that helps a novice slows down a learner who no longer needs it. That is a reason to take the full line away once the learner shows they can say it.
- **Retrieval before being told** ([desirable-difficulties.md](desirable-difficulties.md)): trying to recall the line, even when the try fails, helps the learner remember it later more than being shown it straight away.

## What is not shown by research

- No study tested this ladder (name, then start, then the whole line) or its numbers: one talk unaided to lose the whole line, two to lose the start at 1 XP, the last ten talks counted. They are design choices that follow P3. They can be changed in `RESCUE_FADE` and `RESCUE_WINDOW`.
- A move counts as said when one of its keys appears in the learner's transcript (code, P7). A transcription error can miss a move that was said, or count one that was not. The report says what it found, not that it is certain.

## Design in Lanna

- **Inside the call, not a separate mode.** A stuck moment happens in a real talk, and the strategy has to be found there. A separate drill would practise the lines without the pressure that makes them hard to reach. The downside: there is no warm-up before the first call. A learner who has never seen the moves meets them for the first time mid-talk.
- **Six moves** (`RESCUE_MOVES`): hold the floor, ask for the word, describe it, say the word is missing, ask to hear it again, ask them to slow down. Describing and holding the floor are the circumlocution and fillers Dörnyei trained. Asking for the word, for a repeat or for a slower pace are the meaning-negotiation moves Nakatani's trained group used more.
- **The name first.** "Stuck?" opens a panel with each move's name and when to use it, with no words in the language. The learner tries to say it from that.
- **Then priced help.** Per move: "Start · 1 XP" shows the opening ("Ako sa …?"). "Whole line · 2 XP" shows the line and its meaning. Opening the start and then the rest costs 2 in total, the same as the whole line. The price comes off the talk's XP at the end.
- **Fading per move** (`rescueSupport`): each talk where a move was said unaided counts one, and each talk where its line was opened counts one back. At 1, the whole line is no longer offered. At 2, only the start is, and at 2 XP. Only the last ten talks count. The cost of fading: a learner whose move has faded but who has forgotten it pays more to see its start. Opening it counts back, so the next talk offers the line again.
- **The tutor plays along.** The live prompt asks the tutor to answer a request for a word with the word inside a short sentence, and to repeat or slow down when asked.
- **The report** gets a "Getting unstuck" section: the moves said on your own, the ones that needed help, and what the help cost.
- **The data** is one file per language (`curriculum/slovak|russian|estonian/rescue.json`), checked by `tests/rescue.test.ts`. The test checks that each line is found by its own keys and that the start gives less than the whole line.
