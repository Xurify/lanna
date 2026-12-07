# Tutor accuracy in all three languages, and a smaller base prompt

Date: 2026-12-07. Branch `feat/tutor-accuracy-all-languages`.

## Question

The Slovak tutor reached 1.3% to 1.9% wrong explanation replies by sending exact matches from a checked bank word for word (see [slovak-accuracy-eval.md](slovak-accuracy-eval.md), 2026-11-30). Russian and Estonian learners had no bank: every grammar question went to the model from memory. Two questions:

1. Can the same machinery (checked bank, keyword match, router, verbatim delivery) cover Russian and Estonian, and where does Slovak routing still miss?
2. The base chat prompt is sent on every turn. How much of it repeats itself, and can it shrink by a quarter without losing a rule?

## What was measured

All numbers below come from deterministic code: the keyword matcher (`matchExplanations`, top 1) run on every labeled explanation question in `scripts/eval/chat-explain*.json`, and the composed chat prompt (`composeInstructions("chat")` per profile, in bytes). Bytes ÷ 4 is the usual estimate of tokens. It is not a tokenizer count.

**Live model evals were not run.** No scratch-safe API key was set in the environment. Calling the model with the owner's own key from `.env.local` was ruled out. The `:routed` grading runs from 2026-11-30 remain the latest live numbers for Slovak. Russian and Estonian have no live numbers yet. To get them, run `EVAL_SET=russian npx tsx scripts/eval-chat-explain.ts` (and `EVAL_SET=estonian`) with a scratch key and `LANNA_DATA_DIR` set to a scratch folder.

## Slovak: why routing missed

On `main`, the Slovak bank had 34 entries. Labels were added to every explanation question in the five Slovak sets. Each item's `bank` field holds the entry that should answer it, or `null` when no entry should. Main's matcher scored:

| Set | Labeled | Right top match (main) | Wrong entry attached (main) | Right (this branch) | Wrong (this branch) |
| --- | ---: | ---: | ---: | ---: | ---: |
| core (`chat-explain.json`) | 10 | 10 | 0 | 10 | 0 |
| broad | 32 | 3 | 4 | 32 | 0 |
| fresh | 14 | 14 | 0 | 14 | 0 |
| heldout | 7 | 7 | 0 | 7 | 0 |
| unseen | 21 | 13 | 1 | 21 | 0 |
| **All** | **84** | **47 (56%)** | **5** | **84 (100%)** | **0** |

The broad and unseen misses had two causes:

- **No entry covered the topic.** For 23 labeled questions, the right entry did not exist in main's bank: 18 in broad and 5 in unseen. They covered spelling (i or y), pronunciation and length, Czech false friends, telling the time, days and months, soft feminine nouns, aspect pairs, verb case frames, agreement with special subjects (_deti_, _ľudia_, numbers), _pre_ and _kvôli_, and pronouns after prepositions. These questions went to the model unaided. On this set the model is wrong 11% to 15% of the time without a bank ([slovak-accuracy-eval.md](slovak-accuracy-eval.md)). Eleven entries were added (45 in all). Each one was checked against `.claude/skills/slovak-language`, and each `Checked:` line names the chapter.
- **An incidental word won the match.** Five questions were attached to the wrong entry because a trigger phrase in an unrelated entry matched a passing word. For example, a question about _rozumiem_ matched an entry whose trigger was a bare verb, and a question that mentioned "Czech" matched a sentence-check entry. Those triggers were narrowed to phrases that only the right question uses. The hijack tests in `tests/explanation-bank.test.ts` were updated to match.

## Russian and Estonian

Each language has a new bank of 24 entries: `curriculum/russian/explanations.md` (47,665 bytes) and `curriculum/estonian/explanations.md` (36,158 bytes). Each also has a labeled eval set: `scripts/eval/chat-explain-russian.json` (35 items) and `chat-explain-estonian.json` (30 items). Two items in each set are pushback chats. The topics follow the course chapters in [russian-coverage.md](russian-coverage.md) and [estonian-coverage.md](estonian-coverage.md). Every entry names its chapters of `.claude/skills/russian-language` or `.claude/skills/eesti-language` on its `Checked:` line.

The banks were drafted by Haiku 5.5 and then checked form by form. That check found seven wrong statements before merge:

- **Estonian, sounds:** the entry repeated an invented contrast from the skill itself: _söeda_ "to coals" and _soda_ "soda", from `phonology-and-orthography.md:23`. _Söeda_ is not an Estonian form, and soda is _sooda_. The entry now uses _lõhe_ "salmon" / _lohe_ "dragon" and _töö_ "work" / _too!_ "bring!". The skill line is still wrong. It is outside this change and needs a fix in the skill.
- **Estonian, partitive object:**
  - The entry listed _Väljas ootab inimesi_ as an object example, but _inimesi_ there is a partitive subject.
  - It claimed _mõistma_ always takes the partitive, using a negative sentence as proof. A negative sentence takes the partitive anyway, and _mõistsin selle ära_ takes a total object.
- **Russian, wrong forms:** two wrong forms were shown as forms to say: _новый стола_, and "У меня нет брат" in plain quotation marks. Both now use the struck-out wrong-form markup.
- **Russian, genitive plural:** _грамм_ was given as the rule for units of measure. It is the everyday counting form; the written standard is _граммов_.
- **Russian, glosses:** _Я холодный_ had no gloss. It now reads "I am a cold person".

Keyword routing, which is the code path when the router is unavailable and the fallback for usage questions:

| Set | Items | Labeled with an entry | Right entry | Labeled "no entry" | Kept clean | Wrong note |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Russian | 35 | 30 | 30 | 5 | 5 | 0 |
| Estonian | 30 | 22 | 22 | 8 | 8 | 0 |

**Why one in three Russian items had no note.** The first measurement counted only turns that `isExplanationQuestion` accepts. That left out 10 of the 30 Russian items and 4 of the 22 Estonian items, all labeled with an entry. These were sentence checks ("Is 'Я иду в банке' right?"), "Is it X or Y?" with a long tail, "Find the one error", and pronunciation and word-order questions. In Slovak those turns get reference passages. Russian and Estonian have no reference passages, and their rule checkers (merged from main in #73) check the learner's sentence but explain nothing, so the model answered the why from memory. `partialBankNoteForUsage` now attaches the top bank entry as a partial note (the "may not cover this exactly" intro, never verbatim) when a Russian or Estonian turn asks something (a question mark, or the words error, mistake, wrong or correct) and an entry's trigger matches. On the sets, all 14 such turns get the right entry, and all 13 off-topic questions get none.

**Left out as unsure**, and so still answered by the model:
- **Russian:** the imperative _пей_, the stress of _часы́_ and _язы́к_, and word-initial vowel reduction, where the references disagree.
- **Estonian:** numeral declension (_kaks autot_), _pärast_, _ilma_, _vaatamata_, the illative plural, and the _maju_/_maja_ paradigm, where two chapters of the skill disagree.

## How the banks reach the chat

Before this change, `resolveExplainTurn` returned "normal" for every profile except Slovak, and `runTurn` skipped the router outside Slovak. Now:

- The router runs for any profile whose `curriculum/<profile>/explanations.md` has entries.
- `isExplanationQuestion` recognizes Estonian question words (_miks_, _vahe_, _seleta_), the names of the Estonian cases and the Russian prepositional case, and Cyrillic question words (_почему_, _разница_, _объясни_, _какой падеж_).
- The bank intro and the router prompt name the profile's language. Outside Slovak, they point to `lookup_word` and `research` instead of `slovak_reference`.
- Slovak reference passages stay Slovak only. In Russian and Estonian they return nothing, so a Slovak passage can never be attached. Each course runs its own sentence checker (`checkText` from #73); the checker note and the bank note now sit side by side in every course, where main returned the checker note alone outside Slovak.

## The base prompt

The composed chat prompt is five fragments. Every rule was kept, duplicates were merged, and rules that apply to one language moved into that language's file.

| Profile | Main (bytes) | This branch (bytes) | Change | Estimated tokens saved per turn |
| --- | ---: | ---: | ---: | ---: |
| Slovak | 36,328 | 27,187 | −25.2% | ~2,290 |
| Russian | 30,341 | 22,708 | −25.2% | ~1,910 |
| Estonian | 29,749 | 22,292 | −25.1% | ~1,860 |

Rule inventory:

- **Merged:**
  - "No padding" appeared in the chat file and in Voice; it is now in Voice only.
  - The buttons and the "Why?" app messages are now one section.
  - The "answer first" line appeared twice in the Slovak file.
  - In the Slovak file, `lookup_word` and `check_slovak` are now one bullet.
  - In all three language files, immersion is now part of Bridges.
  - The Slovak "prompt before you tell" rule is now part of the paragraph on production.
- **Moved:** the checker-note rule (`[Checker …]`) left the shared chat file. The Slovak file names every rule its checker covers; the Russian and Estonian files carry one short paragraph that points at `check_russian` and `check_estonian`, whose tool descriptions list the rules.
- **Dropped:**
  - The Russian and Estonian text about the answer card's thinking field. The chat agent has no answer card.
  - The "Never mislead" intro sentence, which repeated the Accuracy section.
- **Kept word for word:** the Slovak list "Rules models, you included, have stated wrongly", the "## Grading an answer" section, the widget JSON examples and "call `draw` after the text".
- **Voice:** now refers to the learner as "they" instead of "him".

`tests/tutor-accuracy-all-languages.test.ts` holds each profile at least 25% below its main baseline, so the prompt cannot grow back unnoticed.

## Cost of the change

- **Coverage:** a bank answers only what it covers. A question just outside an entry still goes to the model with a partial note, and Haiku at `xhigh` is right on most of those, but not all.
- **New entries:** each entry is text the owner has to trust. An entry checked against the wrong chapter would be delivered word for word to every learner who asks. The `Checked:` line on each entry says where to verify it.
- **Keyword routing is measured on labeled sets that were written alongside the banks.** A 100% top match on them is a floor check, not proof that an unseen question will route right. The router model sees the whole catalog and catches some misses that keyword matching would make, but it has no live numbers for Russian or Estonian yet.
- **Usage questions:** in Russian and Estonian, a partial note now goes with any turn that contains a question mark and matches a trigger. That covers more turns than Slovak's explanation-question gate, so an ordinary chat question that happens to use a trigger word (for example "negative") carries an entry it does not need. The intro tells the model to use the entry only if it covers the question. The 13 off-topic items attracted none, but real chat traffic has not been measured.
- **Prompt trim:** shorter wording could change behaviour in ways that only a live eval shows. The trim kept every rule, but this has not been confirmed on a live run.

## Sources

- [slovak-accuracy-eval.md](slovak-accuracy-eval.md): the Slovak bank, router and verbatim delivery, with live numbers.
- `.claude/skills/slovak-language`, `.claude/skills/russian-language`, `.claude/skills/eesti-language`: the references each entry was checked against.
- [russian-coverage.md](russian-coverage.md), [estonian-coverage.md](estonian-coverage.md): the course topics that the Russian and Estonian banks follow.
