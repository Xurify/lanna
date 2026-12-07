# Russian and Estonian parity with Slovak

Date: 2026-12-07. Question: which Slovak features do Russian and Estonian learners miss, and can the no-model ones (scripted scenes, mix-up drills, the rule checker) be brought across without a model call?

## Short answer

- Before this change, Russian and Estonian had stories, phonology pairs, word pictures and lessons, but no scripted Speak scenes, no mix-up families and no rule checker. A Russian or Estonian answer, chat message or tutor reply was never checked by code, so every verdict rested on the model (P7).
- Now each language has five scripted scenes, six mix-up families and its own checker: 19 rules for Russian, 10 for Estonian. The checkers run wherever the Slovak one runs: the note on a chat message, the check on the tutor's own reply, practice-widget vetting, the reading audit, Watch sentence checks, the phrases on the chat board and in the Clozemaster export, and a `check_russian` / `check_estonian` tool for the tutor. None of them calls a model.
- The explanation bank (`curriculum/<language>/explanations.md`) is still Slovak only. Another pull request owns those files and the prompts.

## The matrix

`bun scripts/language-parity.ts --markdown`. "Before" is the same script run against an extracted `git archive main` (`--root`).

Before (main at c6879724):

|  | slovak | russian | estonian |
| --- | ---: | ---: | ---: |
| Stories | 12 | 7 | 7 |
| Scripted scenes | 9 | 0 | 0 |
| Phonology pairs | 27 | 21 | 41 |
| Mix-up families | 5 | 0 | 0 |
| Mix-up pairs | 23 | 0 | 0 |
| Grammar check rules | 14 | 0 | 0 |
| Explanation-bank entries | 34 | 0 | 0 |
| Word-picture words | 57 | 62 | 60 |
| Lessons audited | 138 | 33 | 33 |
| audit:content issues | 0 | 0 | 0 |

After:

|  | slovak | russian | estonian |
| --- | ---: | ---: | ---: |
| Stories | 12 | 7 | 7 |
| Scripted scenes | 9 | 5 | 5 |
| Phonology pairs | 27 | 21 | 41 |
| Mix-up families | 5 | 6 | 6 |
| Mix-up pairs | 23 | 10 | 8 |
| Grammar check rules | 14 | 19 | 10 |
| Explanation-bank entries | 34 | 0 | 0 |
| Word-picture words | 57 | 62 | 60 |
| Lessons audited | 138 | 33 | 33 |
| audit:content issues | 0 | 0 | 0 |

The rule counts are distinct rule names. One name can hold several patterns (Russian `reflexive-ending` covers -ся after a vowel and -сь after a consonant).

## What the checkers catch

The rules were chosen from the mistakes an English speaker who knows Slovak makes in each language, using the coverage notes ([russian-coverage.md](russian-coverage.md), [estonian-coverage.md](estonian-coverage.md)). Only patterns that code can decide with no false alarm on real text were kept.

**Russian** (19 rules). Spelling: the rules for и/ы after ж, ш, ч, щ and after г, к, х, and mixed Latin and Cyrillic letters ([Russian orthography](https://en.wikipedia.org/wiki/Russian_orthography#Spelling_rules)). Verbs: -ся and -сь, -тся and -ться, буду + perfective, начать + perfective. Cases: a pronoun's case after a preposition, н- after a preposition (с ним), в + accusative after a verb of staying, на-places (на улице), к + dative, person nouns after a preposition, the animate accusative (вижу брата) ([Russian grammar](https://en.wikipedia.org/wiki/Russian_grammar)). Also gender agreement of мой/твой/этот, не written apart from a verb, потому что and чтобы.

**Estonian** (10 rules). The verb after ei has no personal ending. The object after a negative takes the partitive (mul ei ole autot). The ma- and da-infinitives after the verbs that pick one (tahan minna, hakkan minema). Meeldima takes the allative (mulle meeldib). Verb agreement, and the right form of olema for each person. Inessive versus illative after a verb of being or going, and koju versus kodus. Postpositions take the genitive (laua peal). The partitive of a pronoun object (armastan sind). Mixed Latin and Cyrillic letters. These follow the standard descriptions in [Estonian grammar](https://en.wikipedia.org/wiki/Estonian_grammar) and the [EKI grammar pages](https://www.eki.ee/books/ekk09/).

## Test results

- **False alarms.** I checked every shipped story sentence (172 Russian, 172 Estonian) and every distinct example sentence in the real lexicons (36,569 Russian, 3,894 Estonian). No rule fired on any of them: 0 false positives. The stories are pinned in `tests/russian-check.test.ts` and `tests/estonian-check.test.ts`. The lexicon sweep was a one-off read of the owner's data folder and is not in the tests, because CI has no lexicon.
- **Traps.** There are 22 Russian trap sentences across all 19 rules and 14 Estonian ones across all 10. Each is caught by the rule that names it, and its corrected sentence comes back clean.
- **Realistic slips.** On the 64 authored wrong options in each language's scenes, the checker caught 1 Russian (2%) and 6 Estonian (9%). Most scene slips are a wrong case ending on an ordinary noun (с молоко, kaks kilod), and code cannot decide those without a full morphology. This is the honest recall figure for free-form mistakes. The traps above measure only that each rule works.
- **Tutor's own reply.** `ownReplyNoteFor` excuses a slip the learner wrote and a slip set against its fix ("Не «моя дом», а «мой дом»"). The first version counted Estonian *ei* as a contrast marker and matched the fix inside the slip (*ei tule* inside *ei tulen*), so it excused every tutor slip that contained a negation. A test found the bug. Now *ei* is not a marker, and the fix must appear apart from the slip.

## Scenes and mix-ups

- **Scenes.** Five scenes per language (café, the way to the station, the market, the ticket desk, the doctor), with six or seven turns each, mirroring the Slovak ones. Every right answer passes its checker, and every lemma on a right answer is a lemma in the real lexicon. Each wrong option explains its slip in one English line.
- **Mix-up families.** Russian has куда/где (and домой/дома, туда/там, сюда/здесь), уже/ещё, знать/уметь/мочь, спрашивать/просить, учиться/учить and этот/тот. Estonian has kuhu/kus (siia/siin, sinna/seal), juba/veel, teadma/tundma, oskama/võima, küsima/paluma and õppima/õpetama.
- **Drillability.** All 18 pairs have between 10 and 48 twin sentences in the real lexicon. A pair needs 3 to be drilled.
- **The probe risk.** These families have no probe lists, so every verified sentence that holds one twin can be drilled. That is the design the Slovak už/ešte family already ships, and it carries the same risk: a few sentences fit both words.

## Not done, and what it costs

- **Explanation bank and prompts.** They are owned by another pull request.
- **Bundle cost.** The chat board runs in the browser, so the chat page now ships both new checkers: about 17 KB gzipped of source (10 KB Russian, 7 KB Estonian) before minification.
- **The other four scenes.** Colleague, family, restaurant and hotel have no script in Russian or Estonian. They fall back to the live scene, as before.
