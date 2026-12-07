# Freestyle fluency: unmonitored generation, temporal flow, and rapid self-repetition

_Lanna, 2026-11-30. Branch `feat/freestyle-fluency`. Code: `src/core/speech-flow.ts`, `src/core/freestyle.ts`, `src/server/freestyle.ts`, `app/api/speak/freestyle/route.ts`, `app/speak/freestyle/page.tsx`, `components/speak/freestyle-player.tsx`, `components/speak/speech-debrief.tsx`, `components/speak/beat-pulse.ts`._

## Why

Lanna already had turn-based role-play (`/speak/tutor`), live voice calls (`/speak/live`), calm solo monologues (`/speak/self-talk`), and sentence-level speed drills (`/speed`). What was missing was a structured bridge between isolated known words and continuous unscripted production — directly addressing the stated bottleneck in [../learner.md](../learner.md): recognizing many words without being able to assemble them into clauses fast enough in live speech.

In addition, `/speak/self-talk` promised post-hoc feedback on what to fix, but only counted static suggested words without measuring pauses, speech rate, or offering targeted repairs or a second pass.

## Evidence

- **Two-step generation and revision.** Liu et al. (2012, *Scientific Reports*) scanned freestyle rappers improvising versus reciting memorized lyrics and observed downregulation of the dorsolateral prefrontal cortex (executive self-monitoring) alongside heightened medial prefrontal and perisylvian language activity during spontaneous generation. They distinguish unmonitored generation from subsequent revision. In second-language speaking, Levelt's speech-production framework similarly notes that heavy online monitoring interrupts clause assembly.
- **Task repetition drives fluency gains.** Repeating the same spoken content raises speech rate and reduces hesitation (Nation 1989; de Jong & Perfetti 2011; Lambert, Kormos & Minn 2017; Thai & Boers 2016). Boers (2014) and Thai & Boers (2016) found that repetition itself does most of the work while tighter time limits can trade accuracy for speed — so Pass 2 repeats the exact same target bar sequence immediately after brief feedback rather than chasing extreme tempo.
- **Temporal fluency measures.** Speech rate and pausing (phonation time ratio, longest hesitation pause, pauses over 1 s) correlate strongly with perceived L2 speaking fluency (Kormos & Dénes 2004; de Jong et al. 2013) and can be measured locally from microphone loudness without an LLM call.
- **Communication strategies and bridge chunks.** Training learners to keep the floor moving with reusable openers and circumlocution strategies reduces silent freezes (Dörnyei 1995; Nakatani 2005).
- **Known material for fluency.** Nation's fourth strand (Nation 2007) requires already-known vocabulary so processing speed — not dictionary lookup — is what gets trained.

## What is not shown by research

- Rhythmic or beat-backed L2 freestyling has not been shown in controlled trials to outperform plain timed monologues for second-language acquisition. The 4-beat countdown runway and optional 60/72/80 BPM pulse are design choices to cue forward momentum and provide a visual target deadline, kept strictly optional and mute-able.
- Rhyme-paired target words are likewise a design choice (inspired by freestyle word-landing drills). Because inflected languages (Slovak, Russian, Estonian) decline nouns and conjugate verbs by syntactic role, any inflected form of a target word counts as a hit so grammar is never distorted to force a surface rhyme.

## Design in Lanna

- **Separate Speak task (`/speak/freestyle`)** so calm solo monologues (`/speak/self-talk`) keep their low-pressure character, while both tasks share the same local flow analyzer (`src/core/speech-flow.ts`) and post-hoc debrief UI (`components/speak/speech-debrief.tsx`).
- **Four-stage progression ladder (P3):**
  1. **Build** — untimed (`Space` advances each bar), 4 bars, bridge openers shown, mastered known words.
  2. **Steady** — 60 BPM (~4.0 s per 4-beat bar), 6 bars, bridge openers shown, optional known-word rhyme pairs.
  3. **Flow** — 72 BPM (~3.3 s per bar), 8 bars, bridge openers hidden until silence exceeds 2.5 s, active known words.
  4. **Improv** — 80 BPM (~3.0 s per bar), 8 bars, 1-bar lookahead, no openers.
  Auto-leveling suggests moving up after two consecutive runs at ≥80% talking time, ≥75% target words used, and no pause over 3.0 s.
- **Two-step session loop:** Pass 1 runs with zero LLM calls and zero mid-run corrections; the debrief shows objective local metrics (words/min, talking %, longest pause with clickable audio jump, target words used) plus at most 3 optional Cheap-model repairs (with `+ Review` enqueue) and a 1-line stall rescue; Pass 2 immediately re-runs the exact same bars ~15% tighter and reports the Pass 1 → Pass 2 delta.
- **All languages:** Target decks pull directly from the active language's lexicon and known/Review words (`loadLexicon`, `knownWords`), phonetic rhyme tails handle both Latin diacritics and Cyrillic vowels, inflected matching checks every lexicon form, and bridge openers cover Slovak, Russian, and Estonian with a clean fallback for added catalog languages.

## Sources

- Liu, S., Chow, H. M., Xu, Y., Erkkinen, M. G., Swett, K. E., Eagle, M. W., Rizik-Baer, D. A., & Braun, A. R. (2012). Neural Correlates of Lyrical Improvisation: An fMRI Study of Freestyle Rap. *Scientific Reports*, 2, 834. DOI: `10.1038/srep00834`.
- Nation, I. S. P. (1989). Improving speaking fluency. *System*, 17(3), 377–384. DOI: `10.1016/0346-251x(89)90010-9`.
- Nation, I. S. P. (2007). The four strands. *Innovation in Language Learning and Teaching*, 1(1), 2–13. DOI: `10.2167/illt039.0`.
- de Jong, N., & Perfetti, C. A. (2011). Fluency training in the ESL classroom: an experimental study of fluency development and proceduralization. *Language Learning*, 61(2), 533–568. DOI: `10.1111/j.1467-9922.2010.00620.x`.
- Boers, F. (2014). A reappraisal of the 4/3/2 activity. *RELC Journal*, 45(3), 221–235. DOI: `10.1177/0033688214546964`.
- Thai, C., & Boers, F. (2016). Repeating a monologue under increasing time pressure: effects on fluency, complexity, and accuracy. *TESOL Quarterly*, 50(2), 369–393. DOI: `10.1002/tesq.232`.
- Lambert, C., Kormos, J., & Minn, D. (2017). Task repetition and second language speech processing. *Studies in Second Language Acquisition*, 39(1), 167–196. DOI: `10.1017/s0272263116000085`.
- Kormos, J., & Dénes, M. (2004). Exploring measures and perceptions of fluency in the speech of second language learners. *System*, 32(2), 145–164. DOI: `10.1016/j.system.2004.01.001`.
- Dörnyei, Z. (1995). On the teachability of communication strategies. *TESOL Quarterly*, 29(1), 55–85. DOI: `10.2307/3587805`.
- Nakatani, Y. (2005). The effects of awareness-raising training on oral communication strategy use. *The Modern Language Journal*, 89(1), 76–91. DOI: `10.1111/j.1540-4781.2005.00269.x`.
