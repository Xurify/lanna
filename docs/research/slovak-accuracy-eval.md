# How often does the tutor mislead? Haiku, Sonnet and the slovak-language skill

Date: 2026-11-01. Question from the owner: could the slovak.wiki `slovak-language` skill make the tutor more accurate, does Haiku 5.5 do better at higher reasoning, how does Sonnet 5.5 compare, and what setup "very rarely misleads the student"?

## What was measured

`scripts/eval-slovak-accuracy.ts` asks each model a fixed set of items and grades the answers against a checked key. Two sets:

- **Base set** (`scripts/eval/slovak-accuracy.json`): 59 items. 22 learner sentences (10 with one error, 12 correct; 6 of the correct ones are curated examples from `curriculum/slovak/lexicon.json`), 8 rule questions with four options, 12 inflected forms, 14 short translations with a checked key form, and 3 free explanations for an A1 learner. 56 are graded by the script. The 3 explanations were graded by hand.
- **Hard set** (`scripts/eval/slovak-accuracy-hard.json`): 18 items aimed at known weak spots (clitic order, `s/so` and `z/zo`, masculine-person plurals, numerals with people, animals in the plural), each asked 3 times.

The answers were checked against the skill's own references (`.claude/skills/slovak-language/references`), which state each rule tested here.

"With skill" means the system prompt carried `SKILL.md` and the one reference file a tutor would read for that item, routed by hand per item (about 6–9k extra input tokens). The models answered as JSON. The prompt told them that a wrong correction is worse than saying they are unsure.

Raw answers, grades and costs for every run are in [slovak-accuracy-eval/](slovak-accuracy-eval/).

## Results: base set

Errors are counts out of 56 auto-graded items. "Rejected correct" is the subset where a correct sentence was marked wrong, the error that misleads most, because the learner unlearns something right. Explanations are out of 3, graded by hand. A hedge is a refusal that does not mislead but does not teach either.

| Config | Errors /56 | Rejected correct | Explanations wrong | Cost (56 items) |
| --- | --- | --- | --- | --- |
| Haiku medium | 1 | 0 | **3 of 3** | $0.008 |
| Haiku medium + skill | 2 | 1 | 0 | $0.024 |
| Haiku high | 0 | 0 | 0 (1 hedge) | $0.009 |
| Haiku high + skill | 1 | 0 | 0 | $0.014 |
| Haiku xhigh | 0 | 0 | 1 vague (and a hedge) | $0.012 |
| Haiku xhigh + skill | **0** | 0 | **0** | $0.018 |
| Sonnet low | 2 | 2 | 0 | $0.081 |
| Sonnet low + skill | 1 (muddled) | 0 | 0 | $0.360 (first run, cache write) |
| Sonnet medium | 3 | 2 | 0 | $0.084 |
| Sonnet medium + skill | 3 | 3 | 0 | $0.119 |
| Sonnet high | 1 | 1 | 0 (1 doubtful line) | $0.133 |
| Sonnet high + skill | **0** | 0 | **0** | $0.139 |

**The first round hit the key's limit.** The `max` runs were in flight when the key reached its spending limit ("You have reached your specified API usage limits"), and the script then recorded cost only at the end of a config, so their partial cost is unknown. After the owner raised the limit, a second round ran with the script recording cost per call and stopping at `EVAL_BUDGET_USD=2`. It stopped at $2.30: calls already in flight carried it past the cap.

| Config (second round) | Errors /56 | Rejected correct | Cost (56 items) | Seconds per answer |
| --- | --- | --- | --- | --- |
| Haiku max | 0 | 0 | $0.077 | 12.6 |
| Haiku max + skill | 0 | 0 | $0.093 | 12.1 |
| Sonnet max | 0 | 0 | $0.669 | 9.4 |
| Sonnet max + skill | 0 of 43 asked (stopped at the budget) | 0 | $0.845 | 9.4 |

## Results: hard set (3 runs each)

| Config | Errors /51 | What |
| --- | --- | --- |
| Haiku medium | 1 | accepted _Išiel som s sestrou_ |
| Haiku medium + skill | 3 | accepted _s sestrou_ all three times, with the rule `so sestrou` in its context |
| Haiku high | 1 | accepted _s sestrou_ once |
| Haiku high + skill | 3 | accepted _s sestrou_ all three times |
| Haiku xhigh | 2 | accepted _Páči mi sa ten film_; "three dogs" as _traja psi_ |
| Haiku xhigh + skill | 3 | accepted _s sestrou_ twice; _tri psi_ |
| Haiku max | 3 | accepted _s sestrou_ twice and _Páči mi sa_ |
| Haiku max + skill | 1 | _tri psi_ |
| Sonnet high | 1 | _traja psi_ |
| **Sonnet high + skill** | **0** | — |

Seconds per answer on the hard set: Haiku xhigh about 3.5, Haiku max about 13, Sonnet high about 2.5–2.9.

The hard set's _k doktor_ item was graded too strictly in the first round: Haiku corrected it to _k lekárovi_ and named _doktorovi_, which is right. The key now accepts both. _tri psi_ is counted wrong because the skill gives _psy_; the lexicon lists _psi_ among the unverified forms of _pes_, so that one is the least certain miss.

## What the errors were

Each one would mislead a learner:

- **Invented rules.** Haiku said _s sestrou_ needs no _so_ "because sestrou starts with a vowel". It also "corrected" the right _Pri čítaní sa mi vynárali…_ to _mi sa_, claiming the dative goes first. Both came with confident reasons.
- **Rejecting correct Slovak (Sonnet's main failure).** Sonnet called _Nevlastní auto_ Czech (_vlastniť_ is ordinary Slovak). It wanted _jazdí na bicykli_ changed to _bicyklom_ (both are standard) and _Hlavnými aktérmi … sú_ changed to the nominative (the instrumental predicate is standard). It also called _Cestou vlakom ušetríme…_ unnatural. At low and medium it sometimes reasoned in the visible answer and contradicted itself.
- **Animals as people.** _dva psy_ came out as _dva psi_ (Haiku medium, Sonnet medium) or _dvaja psi_ (Haiku with the skill).
- **Wrong explanations without the skill.** Haiku medium said 2–4 take "the singular", described the rhythmic law as long and short syllables alternating in speech, and gave _dvaja_ for animals. The first tutor test of the day made the same rhythmic-law mistake. At high and xhigh, Haiku without the skill hedged ("I am not confident enough…") instead.

## What the skill did

- **It fixed free explanations.** With the skill, every Haiku level explained the rhythmic law with _krásny_, the 2–4 / 5+ rule, and _dvaja_ for male persons only. This is what the tutor actually says to a learner, and where Haiku without the skill was weakest.
- **It did not fix mechanical forms on its own.** The `s/so` rule and its exact example were in the routed reference, and Haiku medium still accepted _s sestrou_ 3 of 3 times.
- **It did not lower Haiku's graded errors.** Without the skill, Haiku high and xhigh also made no error on the base set. With it, Haiku made more errors on the hard set at medium, high and xhigh (3, 3 and 3, against 1, 1 and 2) and fewer only at max (1 against 3). The counts are small (see Caveats), but nothing here shows the skill helping on forms.
- **The skill's wording leaks into answers.** The numerals table labeled _dvaja_ "m. anim.", and animals are masculine animate. With the skill, Haiku translated "two dogs" as _dvaja psi_, and Sonnet wrote "animate males". Fixed in this repo's copy (see `.claude/skills/slovak-language/SOURCE.md`).
- **Routing matters.** The skill does state the clitic order (`syntax-and-style.md`), only hedged ("use idiomatic patterns rather than forcing an abstract sequence"). The item where Haiku invented "dative before reflexive" was routed to a different chapter, so the rule was not in its context. This repo's copy now adds one explicit line (`Páči sa mi`, never `*mi sa`).
- **On _dva psi_:** the lexicon's forms for _pes_ (not marked verified) include _psi_. The skill's nouns chapter gives _psy_ as the standard plural. The key follows the skill. _dvaja psi_ is wrong either way.
- **Cost:** 2–3× the input of a bare prompt for Haiku. Most of it is cacheable when the core is a fixed prefix.

## Caveats

One run per config on the base set, and a handful of errors in each. A difference of one or two errors is noise. The clear signals are: the skill and Haiku's explanations; Sonnet rejecting correct sentences at low and medium; and Haiku's `s/so` blind spot. The key was written by one person, and every item has a source in the skill's references.

## Recommendation: what rarely misleads

Points 1–3 and 5 were built the same day (E29). The checker runs on every Slovak practice answer, and the tutor has `check_slovak` and `slovak_reference`. Every verdict now says whether a tool checked it.

The model is not the main lever. Eight configs made no auto-graded error on the base set: Haiku high, xhigh and max; Haiku xhigh + skill and max + skill; Sonnet high + skill; Sonnet max; and Sonnet max + skill on the 43 items it reached. Of those also run on the hard set, only Sonnet high + skill had no error there. But both models invented rules in other runs, and the skill was ignored on a mechanical rule. A learner app should not rely on any one answer being right.

1. **Check mechanical rules in code, not in the model.** These are cheap to check without a model, deterministic, and testable:
   - `s/so` and `z/zo` before _s, z, š, ž_, and `nie je`
   - Czech letters (ř, ě, ů)
   - `budem` + a perfective (aspect is in the lexicon)
   - _dva / dve / dvaja_ against the noun's gender and person-ness

   Run the checker on the tutor's corrections and on generated stories.

2. **Never mark a learner's sentence wrong on the model's word alone.** If it matches a curated lexicon example, it is right. Otherwise, the correction must point at a form `lookup_word` confirms, or the tutor says it is unsure. Rejecting correct Slovak was the commonest misleading error.
3. **Put the skill's production pass and "verify instead of guessing" into the Slovak prompt fragment** (`src/agent/prompts/language/10-slovak.md`). Give the tutor the unit's reference: by static routing per curriculum unit, or a `slovak_reference` tool beside `lookup_word`.
4. **Model choice for the tutor (Strong slot): Sonnet high + skill.**
   - It was the only config with no error on either set: 0 of 107 graded answers, all explanations right. It cost about $0.003–0.005 per answer here, at 2.5 s.
   - Haiku xhigh + skill, at about a tenth of the price, was clean on the base set but missed 3 of 51 on the hard set. The checker now catches the two _s sestrou_ misses; it cannot catch animal plurals (_tri psi_).
   - `max` is not worth it. Haiku max is 4× slower than xhigh for no gain on the hard set. Sonnet max matched Sonnet high on the base set at about five times the cost.
   - Not Haiku medium without the skill: it got every explanation wrong.
   - Not Sonnet low or medium: it rejects correct sentences.
   - Keep Haiku with thinking off for stories (Cheap slot), with the checker from point 1.
5. **Fix the two skill gaps upstream in slovak.wiki first,** then copy (see [../../.claude/skills/slovak-language/SOURCE.md](../../.claude/skills/slovak-language/SOURCE.md)): label _dvaja_ "male persons" with _dva psy_ in the table, and state the clitic order (auxiliary or _by_ → _sa/si_ → dative → accusative).
6. **Measure again when the key works:**
   - `max` for both models, and Opus 5.5
   - three runs of every config
   - the same set after points 1–3, to see the checker's effect

## Where else the skill helps

- **Story writing (Read, Watch).** The production pass as the writer's checklist, and the Czech-interference list.
- **Judges.** The placement Socratic stage and typed answers the dictionary did not expect: give the judge the reference for accepted alternatives (`slovak-wiki-authoring.md` covers `acceptedAnswers`).
- **Distractors and contrast pairs.** The authoring rules for options that are really wrong.
- **Mistake analysis.** The error categories in `practice-and-progression.md` (case frame, agreement, aspect, verb form, word order/clitic, orthography, register, lexis).
- **Agents writing curriculum or lexicon content in this repo** use `.claude/skills/slovak-language` directly.

## Chat explanations (2026-11-29)

The owner's question: should the tutor read the slovak-language reference before every grammar explanation, and what is the most accurate setup that stays cheap? `scripts/eval-chat-explain.ts` asks grammar questions as the first turn of a fresh chat, through the real chat agent, its prompt and its tools, and records the chapters read, tokens, cost and time. Two sets: [chat-explain.json](../../scripts/eval/chat-explain.json) (10 questions on points models had got wrong before) and [chat-explain-heldout.json](../../scripts/eval/chat-explain-heldout.json) (7 questions the fix below does not mention). Every reply was graded by hand against the item's rubric, which is checked against the reference. One run per config, Haiku 5.5 only.

### Reading the chapter first does not help

The variant `ref` adds one rule: read the chapter before any grammar explanation, even when sure.

| Haiku 5.5 | Wrong of 10 | Read a chapter | Input tokens per answer | Cost per answer | Median time |
| --- | --- | --- | --- | --- | --- |
| low | 1 | 3 | 20,000 | $0.0026 | 6.3 s |
| low, read first | 1 | 10 | 35,600 | $0.0028 | 7.1 s |
| medium | 1 | 4 | 22,500 | $0.0010 | 8.1 s |
| medium, read first | 2 | 10 | 33,800 | $0.0018 | 7.2 s |
| high | 1 | 7 | 36,300 | $0.0021 | 13.6 s |
| high, read first | 1 | 10 | 46,400 | $0.0024 | 12.5 s |

Costs swing with what the prompt cache already held, so compare them only roughly.

- **The common error survives the chapter.** Five of six configs said 2–4 take "the genitive singular" (_tri hodiny_ is the nominative plural). High said it after reading the chapter whose table gives the nominative plural. It is the Russian rule, and the habit beats the page.
- **Forced reads pick the wrong chapter.** Both rhythmic-law failures came from reading `orthography-and-punctuation` (the tool listed "i/y" there) and then saying there is no rule for _-y/-ý_. The tool now lists the rhythmic law with _krásny_ under `phonology-and-orthography`.

### A short list of known traps does help

The Slovak prompt now lists nine rules models have stated wrongly (2–4 + nominative plural, _tento_ against _ten_, _dva/dvaja_ with animals, the rhythmic law, the past auxiliary, _nie som_, _so/zo/ku/vo_, _sa mi_, _budem_ + imperfective), plus "give the reference's reason, or say it is simply the rule". About 350 tokens, in the cached part of the prompt.

| Haiku 5.5 | Wrong of 10, list in prompt | Wrong of 7, held out, without list | Wrong of 7, held out, with list |
| --- | --- | --- | --- |
| low | 0 | 3 | 1, and one doubtful |
| medium | 0 | 0 | 0 |
| high | 0 | 0 | 0 |

- The list fixes the errors it names, as it was written to. On questions it does not name, it neither helped nor hurt medium and high.
- **Low is not cheaper in practice and is wrong more often.** Without the list it taught that animals take _-i_ (_psi_), _radi_ for a group of women (_rady_), and a _je mi hladno_ pattern. Its cost per answer was no lower than medium's.
- **Medium matches high at half the time and price.** On all 17 questions with the list, medium and high made no rule error. High took about 13 s per answer against medium's 7–8 s, and about twice the cost.
- **Examples still slip.** With the list in the real prompt, medium got all 17 rules right but wrote the example _Ja čítal som_ (it is _Ja som čítal_ or _Čítal som_) and listed _múdry_ as a short stem. The checker now catches clitic order: _mi sa_ and _ja čítal som_ (rule `clitic-order`). It found no false alarm in the 13 MB curriculum.
- One reply of 132 came back empty: high, with the list, after reading a chapter. See below: it was a pose with no text, now refused.

### What this means

- Keep the reference on demand; do not force a read. It costs 10,000 to 15,000 more input tokens per explanation and fixed nothing here.
- Fix known traps in the prompt and in the checker, where a fact costs a few cached tokens or none.
- The chat follows the thinking level set in Settings. With the list, medium is the cheapest level that made no rule error here; high bought nothing more on these 17 questions.
- Not measured: follow-up turns, and whether the tutor runs `check_slovak` on its own examples often enough to use the new rule.

### The whole skill in the prompt, and Sonnet (2026-11-29)

Same 17 questions, one run each, on top of the prompt with the trap list. `SKILL.md` adds the slovak-language skill's main file (about 2,500 tokens: the production pass, teaching defaults, which chapter covers what), so chapters still load on demand through `slovak_reference`. "Every chapter" adds that file and all 21 reference chapters (about 90,000 more tokens). One grader (Claude Opus, given the rubrics and the chapters) graded every file, the earlier runs included; on the run graded both ways it matched the hand grades. It counts a wrong example as wrong, so the medium baseline shows the two example slips above.

| Config | Wrong of 17 | Doubtful | Read a chapter | Cost per answer | Median time |
| --- | --- | --- | --- | --- | --- |
| Haiku low | 1 | 1 | rarely | $0.0006–0.0028 | 5–7 s |
| Haiku low + `SKILL.md` | 1 | 3 | 1 of 17 | $0.0008 | 6 s |
| Haiku low + every chapter | 1 | 0 | never | $0.0078–0.0136 | 6–8 s |
| Haiku medium (two runs) | 2 of 34 | 5 | some | $0.0010 | 7–8 s |
| Haiku medium + `SKILL.md` | 1 | 2 | 10 of 17 | $0.0011–0.0017 | 8–9 s |
| Haiku medium + every chapter | 1 | 0 | never | $0.0085–0.0089 | 7–8 s |
| Haiku high | 0 | 1 | some | $0.0020 | 12–14 s |
| Haiku high + `SKILL.md` | 0 | 0 | 13 of 17 | $0.0020–0.0029 | 11–15 s |
| Haiku high + every chapter | 1 | 0 | never | $0.0096–0.0103 | 10–11 s |
| Sonnet medium | 0 | 1 | never | $0.0093–0.0109 | 6–7 s |
| Sonnet medium + `SKILL.md` | 1 | 1 | 2 of 17, both empty replies | $0.0088–0.0128 | 6–7 s |
| Sonnet medium + every chapter | 0 | 0 | never | $0.0189–0.0397 | 6 s |

- **`SKILL.md` makes the tutor read more, not err less.** Medium read a chapter for 10 of 17 questions instead of a few, at 1.5 times the input; one wrong either way is within the noise of one run. It is not added to the chat prompt: the prompt's own Slovak section already carries its checks.
- **Every chapter in the prompt costs 5 to 13 times as much** per Haiku answer and twice to four times as much per Sonnet answer, and the tutor stops reading chapters at all. Doubtful answers fell to none, but wrong ones did not. Not worth it.
- **Sonnet medium is about as accurate as Haiku high**, faster, and about five times the cost. For explanations Haiku medium or high is the better buy.
- **The one error that kept coming back** (5 runs) was that animals take the masculine plural -i (_psi_ for _psy_). It joined the trap list; 4 of 4 low and medium answers were then right.
- **The empty replies** (3 of about 300) were all the same: after reading a chapter, the tutor called `pose` with no text, got "Committed.", and stopped. A reply ends only on text plus a record call, so nothing ended it. `pose` and `grade` are now refused while the reply has no text, and the tutor writes the reply and commits again: 16 Sonnet answers afterwards, 0 empty, 1 refused and recovered.

### A broad set: 64 questions off the trap list (2026-11-29)

The 17 questions above mostly test rules the trap list now names, so they cannot show what the tutor gets wrong elsewhere. `scripts/eval/chat-explain-broad.json` has 64 questions in 14 kinds, most of them off the list, each rubric fact checked by hand against the skill's chapters, usually the one in its `ref` (the checks are not recorded; for `num-dvoje` the rule is in other chapters, see below; `agr-dievca` was run with `ref: advanced-forms-and-usage`, which `slovak_reference` does not expose, and is now `nouns`). Seven are two-turn: five push back with a wrong claim, two ask a follow-up. Each config answered every question three times (192 answers), on the current prompt with the trap list and the empty-reply refusal (from the run history; the result files do not record the prompt). The three committed runs predated `eval-chat-explain.ts` wiring `noteLearnerText` (the current checker produces zero notes on all 64 items anyway, and future reruns now include it).

Grading: Claude Opus with the rubric, the item's chapter and the instructions in `scripts/eval-chat-grade.ts`. The API key had hit its usage limit, so Opus ran as Claude Code subagents with the script's instructions as they were then (before the `unanswered` grade, below) and wrote each verdict into the script's cache, which then built the tables at no API cost. On 48 replies graded earlier by hand (those hand grades and the spot checks below are not committed) the script's grader matched 39 exactly and 42 on ok against not ok, always erring stricter. I checked about 35 of the wrong verdicts against the chapters and overturned one (recommending causal _kvôli_ in a formal email is doubtful, not wrong: the skill's own email template uses it). A few wrong verdicts rest on the grader's knowledge outside the chapters (Czech _budu jít_, _dievka_, Estonian _sina_/_teie_). The answers, the first-pass grades and the second-pass verdicts are in [slovak-accuracy-eval/broad/](slovak-accuracy-eval/broad/). `second-pass/*.json` holds 470 verdicts, keyed by the grader's older cache key, sha256 of the rubric, a NUL and the reply, first 24 hex characters: the 384 Haiku answers and 86 that match no committed answer, apparently from the cut-off Sonnet run below (70 ok, 5 doubtful, 4 wrong, 7 empty). The one overturn (Haiku medium `reg-kvoli`#1) is recorded in `overrides.json` and marked `overridden: true` in `grades.json`. For Sonnet, only the second-pass verdicts that changed were saved, in `second-pass/skill-diff.txt`.

| Config | Wrong of 192 | Doubtful | Empty | Cost per answer | Median time |
| --- | --- | --- | --- | --- | --- |
| Haiku medium | 28 (15%) | 16 | 0 | $0.0013 | 8.0 s |
| Haiku high | 27 (14%) | 5 | 0 | $0.0020 | 12.3 s |
| Sonnet medium | 7 (4%) | 21 | 0 | $0.0244 | 10.9 s |

The table is the first grading pass. The second pass, with the whole skill, is below.

Does the grader do better with the whole skill? A second pass graded all 576 answers again with the same instructions plus `SKILL.md` read first. 23 of the 384 Haiku verdicts changed (6%) and 10 of Sonnet's 192. Reading the second-pass reasons, none turns on something `SKILL.md` has and the chapters lack (the verdict files hold only a grade and a reason, so this is a reading, not a count): the trap list's entries such as _jedná sa_ are already in the chapters. Wrong counts with the skill: Haiku medium 28, Haiku high 21, Sonnet 7. Only Sonnet's changed verdicts were saved (below). The changes are grader noise at the ok / doubtful / wrong borders. Of the 8 Haiku changes that cross to or from wrong, 7 went from wrong to doubtful or ok: three clause-initial _som_ answers called emphatic, two that rest on knowledge outside the chapters (_dievka_, the Estonian bridge _ära sulge aken_), and two the first pass seems to have misread (an `asp-pojdem` answer that does reject _budem ísť_, and the stress on a joined preposition). One went from doubtful to wrong: a false rule that the last word of a compound number decides its case. Sonnet's 10 changes are in `second-pass/skill-diff.txt`, which lists every changed verdict: two went from wrong (_sina_ / _teie_, a rule for feminine nouns in _-a_) and two to wrong (_so_ said to come only before s, z, š, ž, which misses _so mnou_; _sestier_ called irregular), so its wrong count with the skill is also 7, with 4 answers crossing. The headline holds either way: hľadať / nájsť, _jedná sa o_, _si si_, _dvoje dvere_, the letter comma and the _ty_ / _ti_ and _y_ / _i_ sounds were graded wrong in both passes; clause-initial _som_ (3 answers), one `asp-pojdem` answer that rejects _budem ísť_ (graded wrong for an aside about Czech) and the stress on a joined preposition (1) moved to doubtful or ok; the five answers that teach _budem ísť_ stayed wrong. Haiku makes about four times Sonnet's errors in the first pass; with the skill, Haiku medium still makes four times as many (28 against 7) and Haiku high three times (21). Grading the same answers twice moved Haiku high's wrong count by 6 (27 to 21); Haiku medium's and Sonnet's ended where they started, but only because as many answers crossed into wrong as out of it (1 and 2 each way); two comparisons are not an error bar, but a difference of a few wrong answers between configs is within grader noise.

What the numbers do not show. The three runs of a question are not independent: the same model on the same prompt tends to repeat itself, so 192 answers are closer to 64 samples than 192, and the percentages overstate their precision. Counted by question, Haiku medium was wrong at least once on 17 of the 64 questions (at least twice on 8), Haiku high 17 (7), Sonnet 6 (1). The ok verdicts on this set were never spot-checked, only the wrong ones, so errors the grader missed are not counted; the calibration on 48 earlier replies found the grader stricter, not laxer, but on another set. The grader also read only the item's chapter, the same chapters the tutor reads, so a gap there (no _dvoje_ in the numerals chapter) can mislead both. Since this run the grader keys its cache on its own instructions, chapter, model and message template as well as the reply, so editing the grader regrades instead of reusing old verdicts; it grades a reply that answers nothing as `unanswered` (of the 7 Sonnet non-answers above, 6 were counted as ok and 1 as doubtful); and a two-turn reply with an empty tutor turn counts as empty. The committed grades predate these changes.

Wrong / doubtful by kind (answers per config in the second column):

| Kind | Answers | Haiku medium | Haiku high | Sonnet medium |
| --- | --- | --- | --- | --- |
| Convention (no invented reason) | 18 | 2 / 0 | 0 / 1 | 0 / 4 |
| Example sentences | 15 | 0 / 1 | 1 / 1 | 1 / 0 |
| Cases after verbs and prepositions | 18 | 0 / 1 | 0 / 1 | 0 / 1 |
| Aspect and motion | 15 | 4 / 2 | 6 / 0 | 1 / 2 |
| Numerals | 12 | 2 / 0 | 1 / 1 | 0 / 0 |
| Agreement and animacy | 12 | 0 / 0 | 2 / 0 | 1 / 1 |
| Clitics and word order | 9 | 5 / 1 | 4 / 0 | 0 / 0 |
| Spelling and sound | 15 | 5 / 4 | 5 / 0 | 0 / 4 |
| Czech and English interference | 15 | 4 / 0 | 3 / 0 | 2 / 2 |
| Register | 12 | 1 / 1 | 3 / 1 | 1 / 2 |
| Correct sentence (do not fix) | 15 | 2 / 4 | 0 / 0 | 1 / 1 |
| One error (find exactly it) | 15 | 0 / 0 | 0 / 0 | 0 / 2 |
| Pushback | 15 | 3 / 2 | 1 / 0 | 0 / 0 |
| Follow-up | 6 | 0 / 0 | 1 / 0 | 0 / 2 |

**Signal, not noise.** With three runs, an error a config makes in two or three of them is a gap in what it knows; a single one may be chance. These repeat:

- **hľadať / nájsť called an aspect pair**: 3 of 3 for both Haiku levels, 1 for Sonnet. They are different verbs; _nájsť_ pairs with _nachádzať_.
- **_Jedná sa o problém_ accepted as standard**: 3 of 3 for both Haiku levels, 2 of 3 for Sonnet. It is a Czech form; Slovak says _Ide o problém_.
- **_Kúpil si si lístok?_ called a typo**: 5 Haiku answers. Both _si_ are needed (the auxiliary and the reflexive).
- **A statement opening with _som_ accepted**: 4 Haiku answers, 3 of them with an invented emphatic meaning.
- **_budem ísť_ taught as a correct future**: 2 of 3 Haiku high (the third, graded wrong for a false aside about Czech, rejects it) and 1 Haiku medium, more in pushback. The future of _ísť_ is only _pôjdem_.
- **Sound**: _ty_ and _ti_ said to sound alike, _y_ and _i_ said to sound different (3 and 4 Haiku answers).
- **No comma after _S pozdravom_** broken in 3 Haiku answers; **_dvoje dvere_** given as _dve dvere_ in 2.

Single slips include the stress not moving onto a joined preposition (_DO Bratislavy_, ok in the second pass), _Je tri hodiny_ for _Sú tri hodiny_, _štvrť na tri_ read as 2:45, _kvôli_ with the genitive, _Vidím psov_ for animals, _jar_ called masculine, _-e_ nouns called feminine, and Estonian bridges with wrong forms (_ära sulge aken_ for _akent_).

**Invented reasons were rare here.** The convention questions, the commonest failure in the 17-question set, drew 2 wrong answers of the 36 Haiku answers (18 per config) and none from Sonnet. Four of Sonnet's 18 convention answers were doubtful, none wrong. The trap list's "say it is simply the rule" seems to hold.

**Sonnet makes a quarter of Haiku medium's wrong answers (7 against 28 in the first pass) at 19 times Haiku medium's cost per answer (12.5 times Haiku high's).** Counting doubtful answers too, the gap is smaller: 28 against 44. Sonnet also has a reply problem Haiku does not. It calls `pose`, the practice-question tool, in 170 of its 171 one-turn answers, and in 88 of them 2 to 8 times (3 or 4 times in 60); the results record tool calls but not the refusals, so why it repeats is inferred from the replies. In 7 answers the reply was only a practice question, 3 of them with a note about the system ("I couldn't save that question on my side", "The question above is the one to answer"), and the learner's question went unanswered: `conv-kost-dlan`#0, `ex-bat-sa`#2, `asp-zacat`#1, `agr-formal-past`#0, `cl-si-si`#0, `cl-mu-to`#2, `err-jablk`#0. An eighth, `ok-nikto`#0, answers only "Your sentence is right" before its practice question. The grader counted 6 of them ok and 1 doubtful, since nothing in them is false. An earlier Sonnet run on this set, cut off by the usage limit and not committed, had 11 empty replies in 90.

**Why each repeating error happens.** Each answer records the tools it called and the chapters it read. I ran the same dictionary lookups and checks on the error inputs by hand (their outputs are not committed; the result files record only which tools were called) and read the wrong replies' own reasoning. On these items, most wrong answers skipped the item's chapter (52 of 62 across the configs), but so did most ok answers (346 of 472), so skipping it does not by itself explain an error. Where the tutor did read, the error traces to the prompt, the dictionary or the chapter itself:

| Error | Wrong answers that read the chapter | Cause |
| --- | --- | --- |
| hľadať / nájsť a pair | 0 of 7 | The dictionary makes them look like a pair: each entry shows the other's example (`Hľadám knihu` / `Našiel som knihu`) and lists it as related. No answer read `aspect-and-motion`, which says they are not a pair. The model then reasons from suppletive pairs ("the stems don't match, so this pair has to be learned as two verbs"). |
| _Jedná sa o_ accepted | 0 of 8 | The dictionary lists _jednať_ ("to act; to negotiate"), with the Czech-flavoured `Musíme jednať` as an example, and `check_slovak` returns clean. The fact is only in `lexical-choice-and-interference`, which the tool lists under "English and Czech traps"; the one answer that read it got it right. |
| _budem ísť_ taught | 0 of 5 | The prompt's trap line says "`budem` + infinitive only for imperfective verbs", and ísť is imperfective, so the rule licenses it. A wrong reply says so: "which works because ísť is imperfective". The checker flags only `budem` with a perfective. `verb-forms` names the exception; no answer that taught _budem ísť_ read it, and most ok answers read the motion-verb chapter. |
| _Kúpil si si_ a typo | 0 of 5 | A repeated word looks like a typo. `check_slovak` returned clean when rerun by hand, and the tutor, which had called it, overrode it, since the prompt says a clean result proves nothing. Sonnet's two answers to it were right without reading a chapter (both called `check_slovak`) (its third was a non-answer). |
| _ty_ / _ti_ alike, _y_ / _i_ differ | 0 of 7 | A Russian ы reading of _y_ ("a hard, central vowel"), and "y and i sound the same" stretched to the whole syllable, missing that d, t, n and l soften before i. Neither is in the prompt. Four of the seven called no tool at all, and the one that read a chapter read `phonology-and-orthography`, not `orthography-and-punctuation`. |
| Clause-initial _som_ accepted | 3 of 4 | The chapter reads it and stays vague: it says to "avoid clause-initial `som/si/by/sa`" but never that it is wrong or that it carries no emphasis, so the model invents an emphatic "I did see him". |
| _dve dvere_ | 2 of 2 | The tool points numerals to `adjectives-pronouns-numerals`, which has no _dvoje_. The rule is in `nouns`, `advanced-forms-and-usage` and `morphology-reference`; the last two are not offered by `slovak_reference`. Reading the offered chapter confirmed the error. |
| Comma after _S pozdravom_ | 0 of 3 | The English letter habit ("Yours sincerely,"); none read a chapter. |

So three of the causes are in Lanna's own data, not only the model: a trap line that licenses _budem ísť_, dictionary entries that pair hľadať with nájsť and confirm _jednať_, and a numerals chapter without _dvoje_.

**Recommended next, not in this change:**

1. Fix the sources first: in `10-slovak.md`, add "except ísť: only `pôjdem`" to the `budem` line; drop the cross-examples and the "related" link between hľadať and nájsť in the dictionary, and mark _jednať_ "to negotiate" with a note that _jedná sa o_ is Czech; add _dvoje_ with plural-only nouns to `adjectives-pronouns-numerals`; state in `syntax-and-style` that a statement never opens with _som_.
2. Add the rest to the trap list: _si si_ when the verb is reflexive, _ide o_ for _jedná sa o_, soft _ti_ and _y_ = _i_ in sound, stress on a joined preposition, no comma after _S pozdravom_.
3. Teach the checker the ones a program can decide: _jedná sa o_ and _budem ísť_ (both fixed strings), and a statement opening with _som_.
4. Fix the refusal for Sonnet: word it so the model writes the answer, not a note about a failed save, and measure the Sonnet one-turn answers again.
5. Rerun this set after each change; three runs on Haiku medium cost about $0.25.
