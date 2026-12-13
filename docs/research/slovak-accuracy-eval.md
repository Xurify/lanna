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

The 17 questions above mostly test rules the trap list now names, so they cannot show what the tutor gets wrong elsewhere. `scripts/eval/chat-explain-broad.json` has 64 questions in 14 kinds, most of them off the list, each rubric fact checked by hand against the skill's chapters, usually the one in its `ref` (the checks are not recorded; for `num-dvoje` the rule is in other chapters, see below; `agr-dievca` was run with `ref: advanced-forms-and-usage`, which `slovak_reference` does not expose, and is now `nouns`). Seven are two-turn: five push back with a wrong claim, two ask a follow-up. Each config answered every question three times (192 answers), on the prompt with the trap list and the empty-reply refusal (before `eval-chat-explain.ts` wired `noteLearnerText`; the checker then produced zero notes on all 64 items anyway, and future reruns now include it).

Grading: Claude Opus with the rubric, the item's chapter and the instructions in `scripts/eval-chat-grade.ts`. The API key had hit its usage limit, so Opus ran as subagents with the script's instructions as they were then (before the `unanswered` grade and the updated cache key, below). On 48 replies graded earlier by hand, the script's grader matched 39 exactly and 42 on ok against not ok, always erring stricter. I checked about 35 of the wrong verdicts against the chapters and overturned one (Haiku medium `reg-kvoli`#1: recommending causal _kvôli_ in a formal email is doubtful, not wrong, because the skill's own email template uses it). A few wrong verdicts rest on the grader's knowledge outside the chapters (Czech _budu jít_, _dievka_, Estonian _sina_/_teie_). The raw transcripts and grade cache dumps from this run are omitted from the repo to keep the tree light.

| Config | Wrong of 192 | Doubtful | Empty | Cost per answer | Median time |
| --- | --- | --- | --- | --- | --- |
| Haiku medium | 28 (15%) | 16 | 0 | $0.0013 | 8.0 s |
| Haiku high | 27 (14%) | 5 | 0 | $0.0020 | 12.3 s |
| Sonnet medium | 7 (4%) | 21 | 0 | $0.0244 | 10.9 s |

The table is the first grading pass. The second pass, with the whole skill, is below.

Does the grader do better with the whole skill? A second pass graded all 576 answers again with the same instructions plus `SKILL.md` read first. 23 of the 384 Haiku verdicts changed (6%) and 10 of Sonnet's 192. Reading the second-pass reasons, none turns on something `SKILL.md` has and the chapters lack: the trap list's entries such as _jedná sa_ are already in the chapters. Wrong counts with the skill: Haiku medium 28, Haiku high 21, Sonnet 7. The changes are grader noise at the ok / doubtful / wrong borders. Of the 8 Haiku changes that cross to or from wrong, 7 went from wrong to doubtful or ok: three clause-initial _som_ answers called emphatic, two that rest on knowledge outside the chapters (_dievka_, the Estonian bridge _ära sulge aken_), and two the first pass seems to have misread (an `asp-pojdem` answer that does reject _budem ísť_, and the stress on a joined preposition). One went from doubtful to wrong: a false rule that the last word of a compound number decides its case. Of Sonnet's 10 changes, two went from wrong (_sina_ / _teie_, a rule for feminine nouns in _-a_) and two to wrong (_so_ said to come only before s, z, š, ž, which misses _so mnou_; _sestier_ called irregular), so its wrong count with the skill is also 7, with 4 answers crossing. The headline holds either way: hľadať / nájsť, _jedná sa o_, _si si_, _dvoje dvere_, the letter comma and the _ty_ / _ti_ and _y_ / _i_ sounds were graded wrong in both passes; clause-initial _som_ (3 answers), one `asp-pojdem` answer that rejects _budem ísť_ (graded wrong for an aside about Czech) and the stress on a joined preposition (1) moved to doubtful or ok; the five answers that teach _budem ísť_ stayed wrong. Haiku makes about four times Sonnet's errors in the first pass; with the skill, Haiku medium still makes four times as many (28 against 7) and Haiku high three times (21). Grading the same answers twice moved Haiku high's wrong count by 6 (27 to 21); Haiku medium's and Sonnet's ended where they started, but only because as many answers crossed into wrong as out of it (1 and 2 each way); two comparisons are not an error bar, but a difference of a few wrong answers between configs is within grader noise.

What the numbers do not show. The three runs of a question are not independent: the same model on the same prompt tends to repeat itself, so 192 answers are closer to 64 samples than 192, and the percentages overstate their precision. Counted by question, Haiku medium was wrong at least once on 17 of the 64 questions (at least twice on 8), Haiku high 17 (7), Sonnet 6 (1). Most ok verdicts on this set were not spot-checked (spot-checking the 41 `examples` ok verdicts with Gemini found 3 misses: Sonnet's `ex-bat-sa`#2 `unanswered`, Sonnet's `ex-prohibition`#2 overgeneralized `-j` imperative, and Haiku medium's `ex-pat-fem`#2 `"uses the partitive, not the singular"` on Estonian _viis naist_), so errors the grader missed are not fully counted; the calibration on 48 earlier replies found the grader stricter, not laxer, on another set. The grader also read only the item's chapter, the same chapters the tutor reads, so a gap there (no _dvoje_ in the numerals chapter) can mislead both. Since this run the grader keys its cache on its own instructions, chapter, model and message template as well as the reply, so editing the grader regrades instead of reusing old verdicts; it grades a reply that answers nothing as `unanswered` (of the 7 Sonnet non-answers above, 6 were counted as ok and 1 as doubtful); and a two-turn reply with an empty tutor turn counts as empty.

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


## The checker on the learner's turn, and the textbook set (2026-11-29)

The chat puts the checker's note on every learner turn (`chatCheckerNote`, `src/server/turn/agent.ts`), but the eval asked about sentences without it, so it measured a tutor the learner never meets. `:check` on a config now gives every sentence item the same note. The checker also learned three rules the textbooks teach early ([slovak-textbook-gaps.md](slovak-textbook-gaps.md)): `bezo/odo/predo/so/ku` before `mňa, mnou, mne`; `ma/ťa`, not `mi/ti`, after `baví, zaujíma, mrzí, nudí, teší, hnevá`; `dvoje/troje/štvoro` with plural-only nouns (`dvere, nohavice, okuliare, nožnice, rifle, džínsy`). Over 190,783 strings of the Slovak curriculum the new rules fired 0 times; every correct sentence in the three sets stays silent, and every wrong one they cover is caught.

The textbook set (`EVAL_SET=textbook`, 26 items: 10 correct sentences, 8 wrong, 3 choices, 5 translations) tests those points plus `Prší` without `To`, `stretnúť` vs `stretnúť sa s`, `budem darovať`, `Ahojte` and `naň`. Haiku with the skill; base set one run, hard and textbook two runs each ($0.14 in all):

| Config | Base, errors of 56 | Hard, of 34 | Textbook, of 52 | Right | Cost, all three | Mean time |
| --- | --- | --- | --- | --- | --- | --- |
| Haiku xhigh + skill | 1 (_Päť ľudí čaká_ rejected) | 1 (_s sestrou_ accepted) | 1 | 97.9% | $0.064 | 3.5 s |
| Haiku xhigh + skill + check | 0 | 0 | 2 | 98.6% | $0.047 | 3.3 s |
| Haiku medium + skill + check | 0 | 0 | 2 | 98.6% | $0.031 | 2.2 s |

Textbook errors are recounted after one item was fixed: _dva páry nohavíc_ is as correct as _dvoje nohavice_ and was graded wrong. Every error left is the same translation, _Odišli bez mňa_ for _bezo mňa_ (1 of 2 runs without the note, 2 of 2 with it; the note goes only on sentence items, so this is run-to-run noise). All 36 sentence answers per config were right with or without the note: the skill already covers these sentences. The checker never sees the tutor's own Slovak in this eval; in the chat the prompt tells it to run `check_slovak` before it writes a correction, and `bezo mňa` is now on the prompt's trap list.

- **With the note, no sentence verdict was wrong** in 160 answers (80 per config); without it, 2 of 80 were (a wrong _s sestrou_ accepted, a correct _Päť ľudí čaká_ rejected). It also cost a quarter less, since the tutor reasons less once the form is settled.
- **Medium with the note matched xhigh** at half the cost of xhigh without it, and two thirds of the time. With the checker in the loop, the reasoning level buys nothing measurable on these sets.

## The checker on the tutor's own reply, and the production set (2026-11-29)

The textbook set's last errors were the tutor's own Slovak: it wrote _Odišli bez mňa_ while the checker note sat only on the learner's text. Before `pose` or `grade` commits a reply, the chat now runs the checker over the tutor's own text (`ownReplyNote` in `src/core/slovak-check.ts`, `ownSlipOf` in `src/agent/teacher-agent.ts`). Only issues with a single certain fix count, and a form the learner wrote or the reply also gives corrected (a quote or a contrast) is left alone. A slip blocks the commit once with the corrected form, and the tutor adds one line with it; the reply has already streamed, so it is a correction, not a hidden rewrite. A reply that commits nothing is not checked.

The production set (`EVAL_SET=produce`, 17 translations) asks for Slovak whose natural form hits a rule the checker knows: `so mnou`, `bezo mňa`, `ku Gabrielovi`, `Baví ma`, `dvoje dvere`, `nie je`, `páči sa mi`, `napíšem`. In the eval, `:own` gives an answer that trips the checker back once with the same note. Haiku medium with the skill and the learner-side note, 3 runs each:

| Config | Produce, errors of 51 | Textbook, of 78 | Cost, both |
| --- | --- | --- | --- |
| without `:own` | 1 (_bez mňa_) | 3 (_bez mňa_ twice, one choice) | $0.033 |
| with `:own` | 0 | 2 (an error sentence accepted, _dve páry nohavíc_) | $0.029 |

Every _bez mňa_ is gone, and three runs earlier without the learner-side note showed the same (4 errors to 1 on the production set). At low effort without the skill the check halves nothing: 16 errors became 10, and three revised answers still said _bez mňa_, so the check needs the skill's rules to act on. After the second textbook pass was synced, the same `:own` config made 1 error of 51 on the production set (_Príď zajtra za mnou_, correct and now accepted), 1 of 78 on the textbook set (the choice) and 2 of 168 on the base set, one a correct _Päť ľudí čaká_ rejected, for $0.085 in all.


### The second textbook pass, measured, and the check in the real chat loop

The second-pass set (`EVAL_SET=second`, 28 items) tests what the full Tesseract read added: _Taliani_, _Angličania_, _polí_, _múzeí_, _ihrísk_, _priateliek_ vs. _kamarátok_, _Agassiho_, _Dostojevského_, _aby_ + past, _opýtať sa_ + genitive, _zľaknúť sa_ + genitive, _obviniť z_, _investovať do_, _považovať za_, _tráviť čas_ + instrumental and _školenie_. The "before" run used the skill as it was before the sync (commit `d0601bbd`). Haiku medium, skill and note, 3 runs each:

| Skill | Errors of 84 | Cost |
| --- | --- | --- |
| before the second pass | 5 | $0.033 |
| after | 0 | $0.029 |
| after, with `:own` | 0 | $0.017 |

The old skill fixed _Opýtal som sa informátorke_ to the accusative _informátorku_ every time (the reference had no frame for _opýtať sa_), and declined _Agassi_ only once in three runs. The other new rows the model already got right.

The chat eval (`scripts/eval-chat.ts`) now wires the own-reply check as the server does and counts the replies it sent back. Haiku medium wrote _bezo mňa_ in both new scenarios, even when told to use the Czech form, so the check had nothing to fire on. A scripted run of the real chat loop (`tests/own-reply-check.test.ts`) found what the eval's rerun could not: after the check held a `pose`, the turn ended because the reply already had text and a record call, so the tutor never added its correction line. A sent-back call now keeps the turn open, and the note no longer lists each slip twice.

The PR's "Try it" steps, run in the sandboxed app with Haiku medium, found one more slip. Asked "How do I say 'without me'?", the tutor gave _bezo mňa_ and then added "_bezo mnou_ = 'without me' (instrumental)", and _bezo mnou_ landed in the chat's word list. The cause was the prompt's own line, which listed `bezo` among the prepositions that vocalize "before `mňa`, `mnou`" without saying which case each takes. The own-reply check let it through because _bezo mňa_ stood elsewhere in the reply, and it took that as a contrast. Three changes: the prompt now says the vowel does not change the case (`bez`, `od` genitive; `s` instrumental; `cez` accusative); a new checker rule, `preposition-case`, flags _ja_ in the wrong case after `bez`, `od`, `do`, `u`, `okrem`, `pre`, `cez`, `k` and `s`; and a contrast must now sit in the same sentence as its fix with a word that marks it wrong ("not", "say", "instead", "nie", →). On the rerun all six prompts were right, the _bezo mnou_ line was gone, and the quiz widget drilled _Oni ___ bezo mňa_.

### Plain replies and repeated runs (2026-11-29)

Until now the own-reply check ran only when a reply held a `pose` or `grade` call, so a plain reply with a slip went to the learner unchecked. Now a plain reply is checked at the end of the turn too, and a slip is sent back to the model once as a hidden note (`own-reply-check`, never shown in the chat), which asks for one short correction line. The six try-it prompts each ran once, so they were run again with `EVAL_CHAT_ONLY` and `EVAL_CHAT_REPS` in `scripts/eval-chat.ts`, on Haiku medium:

| Scenario | Runs | Right form in the answer | Own reply sent back | Follow-up repeats the whole quiz |
| --- | --- | --- | --- | --- |
| without-me (two turns) | 5 | 10 of 10 turns _bezo mňa_; bare _bez mňa_ only as "never bez mňa" | 0 | – |
| own-slip, note before the fix | 5 | 5 of 5 | 2 | 2 of 2 |
| own-slip, note says "do not write it again" | 8 | 8 of 8 | 3 | 0 of 3 (one restated the question in a line) |

The held-pose follow-up used to write the whole quiz a second time below the first, so the learner read it twice. Telling the model the learner already sees the reply fixed that in these runs. A form the tutor rejects (`say: bez mňa` in "I won't accept…") no longer reaches the word list, because the board drops phrases the checker would fix.

## Is every reason in an explanation true? (2026-11-29)

The earlier tables grade the one point a question asks about. A reply also gives reasons and examples along the way, and a wrong one teaches a wrong rule as well as a wrong form. `scripts/grade-chat-claims.ts` lists every claim in a reply (rules, reasons, examples, comparisons with Czech) and has Claude Opus 5.5 mark each one right, wrong or doubtful. It grades each reply separately, against the item's rubric, `grammar-core` and the expected chapter. `scripts/eval/chat-explain-fresh.json` holds 14 questions written before any fix and never used for tuning: negation and case, svoj, comparatives, the imperative, genitive plural, the vocative, the conditional, ktorý, -ovať verbs, the locative after k, smiať sa, possessives, the instrumental plural.

The tutor is Claude Haiku 5.5 (medium) in the chat agent, with the own-reply check. Each question was asked 3 times. Count: replies with at least one wrong claim.

| Set | Before | After the first fix |
| --- | --- | --- |
| main (10 questions) | 5 of 30 | 7 of 30 |
| heldout (7) | 7 of 21 | 5 of 21 |
| fresh (14) | 11 of 42 | 14 of 42 |
| **all** | **23 of 93 (25%)** | **26 of 93 (28%)** |

Both columns were graded the same way, through the `claude` CLI. The API grader had given 5, 6 and 11 for the "before" column, so the grader is stable to within a reply or two.

**The first fix did not help.** It replaced whole-chapter reads with a passage search (`slovak_reference` with `query`, `src/core/reference-search.ts`) and told the tutor to say "it is simply the rule" when no passage covered a point. The tutor searched in 76 of 93 replies. The failures came from two sources:

- **Retrieval put the wrong passage on top.** For "locative v parku" the first hit was "Genitive singular -a or -u is lexical". The tutor then taught that the locative ending is lexical and that "there is no reliable rule", when -u after k, g, h, ch is the rule. Table rows had been indexed without their header, so a query naming the case could not reach a row, and *imperative* matched *impersonal*.
- **"It is simply the rule" turned into "there is no rule".** The fallback wording invited a denial in exactly the cases where retrieval missed.

**What changed after that**, all of it deterministic and covered by tests:

- Search: table rows carry their heading and header, stems drop case-ending vowels (pošta, poštu, pošte → post), longer words keep more letters (imperative ≠ impersonal), a short query needs only one hit, and a match in a heading counts twice. Locative, genitive plural, imperative and vocative queries now lead with their own section (`tests/reference-search.test.ts`).
- The fallback tells the tutor to explain from the passage whose heading names the point, search again or read the chapter, and if still nothing, give examples and say it is not certain of the reason, "never claim there is no rule".
- A new checker rule, `past-agreement`, catches a singular past form beside *sme* (*čítal sme* → `čítali sme`), the second most common slip in the graded replies. It runs only with the dictionary, which rules out nouns in -l (hotel, festival), and skips a word after a preposition (*Na gril sme*). Run over the bundled lexicon, the audio script and every reference chapter, it gives 0 false hits. Without the rule, the own-reply check had caught *Ja čítal som* and had the tutor correct it in the same turn, but *čítal sme* got through.
- One rubric was wrong: the fresh `instrumental-pl` item had called *so ženami* an error, but *so* goes before ž too. Two graders flagged it, and it is fixed in both graded columns above.

**Measured with the improved search, an unseen set, Opus 5.5, and the explanation bank (2026-11-29).** Once credits reopened, the baseline with the improved search (`head` at `854ebc2c`) ran on the 31 questions above plus a new 21-question set ([chat-explain-unseen.json](../../scripts/eval/chat-explain-unseen.json): `do` vs `na` places, duration vs `za`, `nie som` vs `nebol`, animate accusative, `-sko` locative, `dvoje`, formal `vy` past, `pôjdem`, imperative aspect, `keby`, `sa`/`si`, `veriť`, `ticho`/`ten`, `ísť`/`chodiť`, clitics, `svoj`/`jeho`, `naňho`/`naň`, genitive plural, `lepší`, `ktorý`, `pre`/`kvôli`). Each question ran 3 times (156 replies per config across the four sets), graded claim by claim by `claude-opus-5-5` through the CLI.

Count: replies with at least one wrong claim.

| Config (3 runs per question) | main (/30) | heldout (/21) | fresh (/42) | 3-set total (/93) | unseen (/63) | All 4 sets (/156) | Cost / answer | Median time |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Haiku medium, improved search (`head`) | 6 | 8 | 9 | 23 (25%) | 18 | 41 (26%) | $0.0011–0.0012 | 8.1–9.1 s |
| Haiku medium + passages pre-attached | 5 | 4 | 10 | 19 (20%) | – | – | $0.0011–0.0012 | 7.2–10.3 s |
| Haiku medium + bank only | 3 | 2 | 3 | 8 (9%) | 15 | 23 (15%) | $0.0009–0.0011 | 6.5–8.4 s |
| Haiku medium + bank + passages (round 1) | 4 | 1 | 2 | 7 (8%) | 8 | 15 (10%) | $0.0010–0.0012 | 6.5–7.5 s |
| Haiku medium + bank + passages (round 2) | **1** | **0** | **4** | **5 (5%)** | **10** | **15 (10%)** | $0.0011–0.0012 | 6.4–8.5 s |
| Haiku medium + `context` (bank-first, root-cause fixes) | 2 | 1 | 4 | 7 (8%) | **8** | **15 (10%)** | $0.0010–0.0011 | 7.3–8.7 s |
| Opus 5.5 medium (tool search) | 1 | 2 | 1 | 4 (4%) | 4 | 8 (5%) | $0.0536–0.0638 | 21.0–24.2 s |

- **Improved search alone stayed at 23 of 93 (25%).** Haiku searched on 132 of 156 questions, but still invented broad rules or fell back on habits across `sa`/`si`, `so`, `studenti`/`stoly`, `comparatives`, and `v`/`na`.
- **Pre-attaching the passages (`passages`) cut wrong replies only slightly** (23 → 19 of 93) because Haiku still paraphrased rules too broadly (omitting `so mnou`, `-i` locatives, or `hrdina`-type accusatives).
- **The checked explanation bank (`curriculum/slovak/explanations.md`, 34 entries) cut wrong replies from 26% to 10% overall** (41 → 15 of 156) at Haiku's price (~$0.0010–$0.0011/answer, 50× cheaper than Opus and ~3× faster).
- **Root-cause audit of the round-2 failures (and the `context` rerun):** Inspecting every wrong reply in round 2 exposed four structural bugs, all fixed and re-measured in the `context` row above (without adding unseen-specific bank entries):
  1. **Source bugs:** `orthography-and-punctuation.md` §2 stated `"The spelling is the only signal: ty (you) vs. ti (to you)"`, which is false about sound (`ty` [ti] vs. `ti` [ťi]) and drove 7 repeat errors on `spelling-ticho-versus-ten`; `explanations.md` stated `"When a consonant cluster would end the word, a vowel is inserted"` (false for `mesto → miest`, `cesta → ciest`, `lampa → lámp`), driving 6 repeat errors; and `possessives` said `"the owner has a word of its own"`, driving 3 of 3 errors in `fresh`. All three are fixed, and all 10 edited/unchecked bank entries passed `grade-chat-claims.ts` with **0 wrong claims** (149 claims graded).
  2. **False-positive bank triggers:** Generic single words (`si`, `ten`, `this`, `that`, `which`, `without`, `dva`, `dve`, `hodiny`, `past`, `genitive`) hijacked unrelated unseen questions (`imperative-warn-vs-prohibit` → `sa-and-si`, `reading-two-hours-vs-finished` → `past-tense` + `numbers-and-nouns`, `spelling-ticho-versus-ten` → `demonstratives`, `locative-countries-sko` → `ktory`). Cleaning those triggers eliminated every hijack across all 52 questions (`tests/explanation-bank.test.ts`).
  3. **Conflicting raw-question passages:** Appending `referencePassages(rawQuestion)` alongside a matched bank entry injected `Genitive singular -a or -u is lexical` into `v parku` and matched `slovak-wiki-authoring.md` / `Different stems` on conversational words (`different`, `change`, `ways`). `explanationContextFor` now returns the checked bank entry alone when matched and falls back to passage search only when unmatched, excluding authoring docs (`slovak-wiki-authoring`, `practice-and-progression`) and ignoring conversational filler words in `src/core/reference-search.ts`.
  4. **90-word / one-sentence compression trap:** `src/agent/prompts/chat/10-chat.md` now exempts grammar rules from dropping qualifiers/exceptions to stay under 90 words (allowing up to ~120 words) and tells the tutor to check that its closing quiz word follows the rule it just stated.
- **What the `context` rerun proved:** All systematic repeat errors vanished (`possessive` 3→0, `genitive-plural-kniha-versus-okno` 2→0, `do-versus-na-shop-post` 1→0, `locative-countries-sko` 1→0, `clitic-second-position-mi` 1→0, `ty`/`ti` sound bug 2→0), and `unseen` dropped to **8 of 63 (13%)** at lower token cost ($0.0010–$0.0011/answer). The remaining 15 errors across 156 answers are almost entirely 1-of-3 single-run Haiku paraphrase slips (`ku` instead of `v` before `k`, calling neuter `poň` "a girl's form", glossing `by som` as "I would be", saying `zo` is used only in `zo školy`) despite having the right text in context — marking **Haiku 5.5 medium's ~10% paraphrase floor**. Dropping below ~10% requires a stronger model on explanation turns (Opus 5.5 already hits 5% without a bank) or returning checked explanations verbatim.

### Intent-routed verbatim bank and thinking boost on unmatched questions (2026-11-30)

Ten of the fifteen errors above came from paraphrasing a checked bank entry that already had zero wrong claims, two came from keyword triggers missing an existing bank entry (`aspect`, `imperative`), and three came from noisy tail passages plus medium-level synthesis on uncovered `unseen` topics.

**Architecture changes:**

1. **Learner-facing verbatim bank (`curriculum/slovak/explanations.md`, `src/agent/models.ts`):** All 34 entries now carry `Topic:` summaries, clean Markdown prose tables instead of raw code fences, and `say:` spans with English glosses (all 34 re-graded claim by claim by `cli:claude-opus-5-5`: 0 wrong across 518 baseline claims and 241 edited claims). When an exact match is cleared by `canDeliverVerbatim` (`src/core/explanation-router.ts`: English primary explanation language, no open quiz `pose`, no attachment, not already shown in the chat), `verbatimEngine` streams the checked Markdown directly through the turn pipeline with zero LLM rewrite.
2. **Non-thinking intent router (`src/core/explanation-router.ts`, `src/agent/explanation-router.ts`):** When `isExplanationQuestion(text)` (`src/core/explain-question.ts`, excluding follow-ups like "Explain it another way") fires on a Slovak turn, a lightweight single-turn call at `thinkingLevel: "off"` (`routerEngineFor`: Cheap slot if configured and keyed, otherwise active Strong engine clamped off) classifies the question against the 34-entry `Topic:` catalog into `{"id": "<entry>" | null, "exact": true | false}`. Non-exact matches fall back to the tutor with the routed bank entry (when any) plus `referencePassagesFor` without hijacking unrelated topics verbatim.
3. **Cleaner passage retrieval (`src/core/reference-search.ts`) + `xhigh` boost on unmatched questions (`src/agent/explain-turn.ts`):** `searchReference` drops trailing passages below 45% of the top passage's score (`MIN_SCORE_RATIO = 0.45`), stripping unrelated tail hits (`orthography · i/í` on `veriť`, noun paradigms on `naňho/naň`). On the remaining `guided` unmatched/`exact: false` turns (~12–19% of `"why"` turns), `engineForExplainDecision` upgrades thinking via `upgradeThinkingLevel(baseEngine, "xhigh")` within the user's BYOK model.

**Unmatched `unseen` benchmark (5 uncovered/ambiguous questions × 3 runs = 15 replies each, leak-free search, graded by `cli:claude-opus-5-5`):**

| Config (3 runs on 5 `unseen` items) | Wrong replies /15 | Claims | Doubtful | Cost / answer | Median time |
| --- | --- | --- | --- | --- | --- |
| `Haiku 5.5 high:context` | 1 (`spelling-ticho-versus-ten#2`) | 110 | 9 | $0.0015 | 9.6 s |
| **`Haiku 5.5 xhigh:context`** | **0** | **109** | 13 | **$0.0029** | 21.7 s |
| `Opus 5.5 medium:context` | 2 (`verit`, `ticho`) | 144 | 10 | $0.0308 | 8.3 s |

`Haiku xhigh` eliminated all wrong claims on the unmatched set at a tenth of Opus's price per answer and only runs when the bank router finds no exact match, so `UNMATCHED_EXPLAIN_THINKING` is set to `"xhigh"`.

**Full 4-set comparison (`:routed` = verbatim exact matches + `xhigh` guided fallback, `EVAL_REPS=3`):**

| Config (3 runs per question) | main (/30) | heldout (/21) | fresh (/42) | 3-set total (/93) | unseen (/63) | All 4 sets (/156) | Verbatim | Cost / answer | Median time |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Haiku medium, improved search (`head`) | 6 | 8 | 9 | 23 (25%) | 18 | 41 (26%) | 0/156 | $0.0011–0.0012 | 8.1–9.1 s |
| Haiku medium + `context` (`runs4`) | 2 | 1 | 4 | 7 (8%) | 8 | 15 (10%) | 0/156 | $0.0010–0.0011 | 7.3–8.7 s |
| **Haiku medium + `routed` (round 1)** | **0** | **2** (`sa-si`) | **0** | **2 (2%)** | **1** (`imperative`) | **3 (1.9%)** | **127/156 (81%)** | **$0.0006** ($0.0000–$0.0010) | **0.9 s** |
| **Haiku medium + `routed` (post-merge `runs6`, `PARTIAL_BANK_INTRO`)** | **0** | **0** | **0** | **0 (0%)** | **2** (`verit#1`, `ticho#0`) | **2 (1.3%)** | **138/156 (88%)** | **$0.0005** | **0.9 s** |
| **Haiku medium + `routed` (`runs7`, zero-unanswered router + `gender`)** | **0** | **0** | **1** (`possessive#1`) | **1 (1%)** | **2** (`clitic#2`, `lepsi#2`) | **3 (1.9%)** | **122/156 (78%)** | **$0.0007** | **0.8 s** |

- **Round 1 (156 of 156 Opus-graded across 2,057 claims):** cut wrong replies from **41/156 (26%) → 15/156 (10%) → 3/156 (1.9%)**, beat Opus 5.5 tool search (`8/156 = 5%`), averaged **$0.0006/answer** ($0.0933 across all 156 replies) and **0.9 s median** (`127/156` verbatim). Only three errors remained: two on `heldout` `sa-si` where the router returned `null`, and one on `unseen` `imperative-warn-vs-prohibit#1` where the router returned `exact: false`.
- **Post-merge `runs6` (156/156 Opus-graded across 2,054 claims, adding `PARTIAL_BANK_INTRO` + PR #40 fixes):** reached **138/156 verbatim (88%)** with **2 of 156 wrong (1.3%)**: **0/30** on `main` (412 claims), **0/21** on `heldout` (305 claims), **0/42** on `fresh` (560 claims), and **2/63** on `unseen` (777 claims; 0 wrong across all 48 verbatim replies and 0/3 on `naňho-dog-versus-naň-key`, with only 1-of-3 slips on `verit-dative-versus-v#1` and `spelling-ticho-versus-ten#0`), at **$0.0005/answer** ($0.0731 total) and **0.9 s median**.
- **`runs7` (156/156 Opus-graded across 1,984 claims, tightening the router to eliminate `broad` `unanswered` hijacks and adding `gender` / `tell` to `isExplanationQuestion`):** scored **3 of 156 wrong (1.9%)** (`main` 0/30, `heldout` 0/21, `fresh` 1/42, `unseen` 2/63) at **122/156 verbatim (78%)**, **$0.0007/answer** ($0.1108 total), and **0.8 s median**. One of the two `unseen` misses (`clitic-second-position-mi#2`) caught an imprecise phrase (`"After že or a comma, the cluster sits right after the conjunction"`, which implied a bare comma starts a clitic slot even before `Keď prišiel, bol som doma`) in both `clitic-order` and `syntax-and-style.md`; both were fixed and `clitic-order` passed `grade-chat-claims.ts` (`cli:claude-opus-5-5`) with **13 of 13 claims right, 0 wrong, 0 doubtful**.

**Post-merge `broad` 64-question comparison (`EVAL_SET=broad`, 3 runs = 192 replies per config, graded by `scripts/eval-chat-grade.ts` with `anthropic/claude-opus-5-5:medium`):**

| Config (3 runs on 64 `broad` items) | Wrong /192 | Doubtful | Unanswered | Empty | Qs ≥1 / ≥2 wrong | Cost / answer | Median time |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `origin/main` Haiku medium (baseline) | 28 (15%) | 16 | – | 0 | 17 / 8 | $0.0013 | 8.0 s |
| `origin/main` Haiku high | 27 (14%) | 5 | – | 0 | 17 / 7 | $0.0020 | 12.3 s |
| Post-merge `runs6` (Haiku med + `:routed`) | **11 (5.7%)** | 11 | **9** (verbatim hijacks) | 0 | 10 / 1 | $0.0016 | 8.3 s |
| **Post-merge `runs7` (Haiku med + `:routed` + `gender` / router fix)** | **12 (6.3%)** | 19 | **0** | **0** | 11 / **1** | $0.0020 | 10.8 s |

- In `runs6`, wrong answers fell from **28 (15%) → 11 (5.7%)**, but all **9 `unanswered`** replies came from false-positive verbatim matches (`asp-hladat` 3/3, `asp-citat` 3/3, `asp-prohibition` 2/3 routed to `aspect`; `fu-transport#1` routed to `instrumental-means`), and the only question wrong in ≥2 runs (`conv-gender-ending`, 2/3) skipped `isExplanationQuestion` and ran at medium without passages.
- In `runs7`, **all 9 `unanswered` replies dropped to 0** (0/192 unanswered, 0/192 empty; `6/192` verbatim, on `agr-vidim-studentov` and `fu-genitive` T1 only) and **`convention` wrong dropped from 4 → 0** (`conv-gender-ending` 0/3). Five categories had **0 wrong answers** (`convention`, `cases`, `aspect-motion`, `agreement`, `clitics-order`), 53 of 64 questions had 0 wrong across all 3 runs, 10 had single-run 1-of-3 slips, and only 1 question (`reg-kvoli`, where `#1` repeats the skill's own formal email template and `#2` misstated genitive case) was graded wrong more than once.
- **To rerun:** Set `LANNA_DATA_DIR` to a sandbox and `LANNA_AUTH_FILE` to the configured key file. Run `EVAL_REPS=3 bun scripts/eval-chat-explain.ts <dir> anthropic/claude-haiku-5-5:medium:routed` for each `EVAL_SET` (`main`, `heldout`, `fresh`, `unseen`, `broad`).
- **To grade a new batch:** Start with a small results file. Use `GRADER=anthropic/claude-haiku-5-5:medium bun scripts/grade-chat-claims.ts out.json <results>` or, for `broad`, `bun scripts/eval-chat-grade.ts <out-dir> <results> --grader anthropic/claude-haiku-5-5:medium`. Both use paid API calls. Set `EVAL_BUDGET_USD` for grading. In-flight calls can exceed it. These examples use Haiku to avoid launching Claude Code per reply. Check missed errors and false alarms before comparing against the historical Opus grades.

### Model-agnostic accuracy prompts, usage-turn passage attachment, and checker rules (2026-11-30)

`runs7` showed that most remaining misses came from three shared failure modes: (1) tutors inventing broad rules or unverified quiz words under the 90-word limit, (2) non-explanation check/usage/register questions (`reg-kvoli`, `int-horky`, `num-o-tretej`) skipping `slovak_reference` passage pre-attachment because they missed `isExplanationQuestion`, and (3) two mechanical errors still caught only by prompt memory (`*s kolegou`, carons written before `e/i/í`).

**What changed:**

1. **Model-agnostic accuracy rules & tool framing:** `src/agent/prompts/shared/15-accuracy.md` now separates stating unconditional rules plainly (`takes`, `is always`, `never`, without diluting them to `"usually"`) from guarding against false absolutes when exceptions or mixed classes break them, requires claim-type verification and verified quiz targets, and clarifies that bundled dictionary misses never prove a word absent from Slovak. `src/agent/prompts/chat/10-chat.md` places accuracy above brevity and quizzing and prepends three accuracy/consistency/grounding checks to `Before you send`. `src/agent/tools/language.ts` and `src/agent/prompts/language/10-slovak.md` align `lookup_word` miss wording and `check_slovak` descriptions.
2. **Reference passage attachment on check/usage turns (`isReferenceLookupTurn`, `referencePassagesForUsage`):** `src/core/explain-question.ts` and `src/agent/explanation-bank.ts` attach relevant reference passages to sentence checks, meaning/false-friend questions, clock-time questions, formal-letter/`ty`/`vy` register checks, and pushback doubts via `explanationContextFor` while keeping vetted bank/router verbatim matching scoped to `isExplanationQuestion`.
3. **Two deterministic `check_slovak` rules (`src/core/slovak-check.ts`, `src/agent/lexicon.ts`):** `hrdina-instrumental` catches masculine-animate `-a` nouns written with `-ou` instead of `-om` across 45 verified lexicon entries with zero valid-form collisions (`*s kolegou` → `s kolegom`); `soft-caron-before-ei` catches `ď/ť/ň/ľ` written before `e/i/í` (`*treťej` → `tretej`), skipping bracketed phonetic transcriptions and numeral `-eurov*` compounds (`dvadsaťeurovú`). Both give zero false positives across the full lexicon and reference chapters (`tests/slovak-check.test.ts`).

**Gemini-only prompt A/B (isolated workflow, Flash tutor + blind Pro grader, zero Claude tokens):**

- **Run 1 (`n = 26` across 12 `broad` items, 8 universal-rule regression guards, 6 `unseen`/`fresh` items):** BEFORE `16 ok, 5 wrong, 1 doubtful, 4 unanswered (5 overhedged)` → AFTER `20 ok, 4 wrong, 1 doubtful, 1 unanswered (1 overhedged)`, fixing `num-o-tretej`, `int-horky`, `reg-kvoli`, `conv-gender-ending`, `conv-gen-a-u`, `cl-som-initial`, and `lepsi-not-dobrejsi`.
- **Run 2 rerun after tightening quantifier wording (`n = 9` subset):** `5 ok, 3 wrong, 1 doubtful, 0 unanswered (0 overhedged)` — `num-prislo` stated the unconditional rule plainly with zero over-hedging.

**Live tool-loop Gemini A/B (`scripts/eval-chat-explain.ts`, graded side-by-side by `google/gemini-4-argon:medium`, 15-RPM-paced 16-item subset due to a 15 RPM regional quota cap under 8-way concurrency):**

| Model & Set | Config | Graded (`wrong` / `doubtful` / `unanswered`) | Cost | Median time | `slovak_reference` calls | Verbatim / Guided / Normal |
| --- | --- | --- | --- | --- | --- | --- |
| `google/gemini-3.8-flash:medium:routed` (`broad`, 12) | BEFORE (`7ac806b9`) | `12 ok` (`0` / `0` / `0`) | `$0.502` | `36.1 s` | `13` | `0 / 3 / 9` |
| `google/gemini-3.8-flash:medium:routed` (`broad`, 12) | **AFTER (`415e0cb3`)** | **`12 ok`** (`0` / `0` / `0`) | **`$0.407`** | **`34.1 s`** | **`8`** | `0 / 3 / 9` |
| `google/gemini-3.1-flash-lite:medium:routed` (`broad`, 8) | BEFORE (`7ac806b9`) | `6 ok`, `2 wrong` (`err-kolegom`, `reg-kvoli`) | `$0.019` | `2.6 s` | `1` | `1 / 1 / 6` |
| `google/gemini-3.1-flash-lite:medium:routed` (`broad`, 8) | **AFTER (`415e0cb3`)** | **`8 ok`**, **`0 wrong`** | `$0.027` | `2.8 s` | `0` | `1 / 1 / 6` |
| `google/gemini-3.8-flash:medium:routed` (`unseen`, 4) | BEFORE (`7ac806b9`) | `4 ok` (`0` / `0` / `0`) | `$0.237` | `98.7 s` | `5` | `1 / 3 / 0` |
| `google/gemini-3.8-flash:medium:routed` (`unseen`, 4) | **AFTER (`415e0cb3`)** | **`4 ok`** (`0` / `0` / `0`) | **`$0.207`** | **`75.5 s`** | **`1`** | `1 / 3 / 0` |

- On weak-tier `gemini-3.1-flash-lite`, `err-kolegom` (`wrong` → `ok`) and `reg-kvoli` (`wrong` → `ok`) both fixed via `hrdina-instrumental` pre-checks and `isReferenceLookupTurn` passage attachment, though `flash-lite` still broke prompt formatting/link discipline (`"Correct:"` before a fix and a fabricated `/lesson?unit=valency-and-prepositions` link on `err-kolegom`), keeping Lite suited to the `Cheap` router slot rather than `Strong`.
- On `gemini-3.8-flash`, AFTER matched BEFORE's `16/16 ok` (`0` wrong) while cutting cost (`-19%` on `broad`, `-13%` on `unseen`), median latency (`-24%` on `unseen`), and redundant `slovak_reference` searches (`13 → 8` on `broad`, `5 → 1` on `unseen`).
- Full Claude Haiku 5.5 reruns (`broad` 64 × 3 and 4-set 156) remain pending Anthropic quota reset.
