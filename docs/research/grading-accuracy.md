# Grading accuracy: how often a right answer is marked wrong, and how often a wrong option is right

**Question:** how often does the app mark a right answer wrong (false negative), give credit for a real mistake (false positive), put a Listen miss down to the wrong cause, or show a "wrong" option that is in fact right? And what in the code causes each repeating failure?

**Date:** 2026-12-07.

## Why it matters

A false negative costs the learner more than a missed point. Being marked wrong for a right answer teaches them to distrust the grader, and the rep then goes to Review as a miss, so they practise a word they already know. A false positive is quieter but worse for learning: the mistake is never noticed, and the form it reinforces is the wrong one. Both break P3 (a rep is retrieval, and its verdict has to be true) and P8 (honest numbers). In a multiple-choice item, a distractor that is also correct punishes the learner for knowing the language. Item-writing guidance treats that as the first rule of distractor design: a distractor is plausible and clearly wrong, and no option is a second key ([Gierl, Bulut, Guo & Zhang 2017, _Review of Educational Research_](https://doi.org/10.3102/0034654317726529); [Haladyna, Downing & Rodriguez 2002, _Applied Measurement in Education_](https://doi.org/10.1207/S15324818AME1503_5)).

## Method

`scripts/eval-grading.ts` calls the graders the app uses, with no model call:

| Task | Grader |
| --- | --- |
| Typed answers (lesson, Review, cloze) | `compareAnswer` in `src/core/language.ts` |
| Listen dictation (one word or the phrase around the blank) | `gradeListen` in `src/core/lesson.ts` |
| Build the sentence | `sameSentence` in `src/core/lesson.ts` |
| Listen causes | `readTyped` in `src/core/listen-analysis.ts` |
| Choose, Build bank and meaning options | `buildLesson` and `chooseOptions` |

**Grading cases.** 310 hand-written cases: 133 Slovak, 93 Russian and 84 Estonian. Each case is an expected answer, what a learner typed, and the verdict a teacher would give: exact, accents (right word, marks missing: partial credit) or wrong. The groups are:

- format characters: curly quotes, a zero-width space and a soft hyphen pasted from another app;
- slips that a teacher accepts: ё written as е, a stress mark pasted with the word, a Latin letter typed in a Cyrillic word;
- accepted variants and words that only look like variants (_akoby_ against _ako by_, _pokiaľ_ against _dokiaľ_);
- cloze punctuation, Build word order, and Listen phrases;
- case, tense, person and minimal pairs, where one letter or one mark is a different form (_mestá_ against _mesta_, _мой_ against _мои_).

**Cause cases.** 56 typed Listen sentences, each with the cause and kind a teacher would name.

**Distractors.** Every unit's lesson is built at every stage with three seeds, and every wrong option is checked: 414 Slovak lessons from `curriculum/slovak/lexicon.json`, plus 99 Russian and 99 Estonian lessons from the fixture lexicons. A wrong option is a problem when:

- it grades as right (`compareAnswer` gives exact or accents);
- it is the same option twice;
- it shares a sense with the answer in the lexicon glosses (_priateľ_ and _kamarát_, both "friend");
- it is another translation of the same sentence.

Run it with `bun scripts/eval-grading.ts` (`--examples` lists each failure; `--json` gives the numbers). `tests/grading-eval.test.ts` holds the targets in `bun run test`.

## Results

| | Baseline | After |
| --- | --- | --- |
| False negatives (a right answer marked wrong) | 50 of 211 = 23.7% | 0 of 211 = 0.0% |
| False positives (a mistake given credit) | 24 of 99 = 24.2% | 0 of 99 = 0.0% |
| Exact graded accents, or the reverse | 10 | 0 |
| Listen cause right | 28 of 56 = 50.0% | 56 of 56 = 100.0% |
| Listen kind right (hearing, grammar, spelling…) | 30 of 56 = 53.6% | 56 of 56 = 100.0% |
| Distractor problems | 16 of 5,463 options | 0 of 5,462 options |

The baseline is `main` at `c6879724`. The cases were written before the fixes, and the fixes were made against them, so 0% on these cases is not 0% in use. A held-out check of 17 cases written after the fixes and kept out of the suite is below.

Baseline confusion matrix (rows are the verdict wanted, columns the verdict given):

| | exact | accents | wrong |
| --- | --- | --- | --- |
| sk exact | 48 | 0 | 20 |
| sk accents | 0 | 17 | 1 |
| sk wrong | 7 | 10 | 30 |
| ru exact | 37 | 10 | 18 |
| ru wrong | 0 | 7 | 21 |
| et exact | 40 | 0 | 11 |
| et accents | 0 | 9 | 0 |
| et wrong | 0 | 0 | 24 |
| **all exact** | 125 | 10 | 49 |
| **all accents** | 0 | 26 | 1 |
| **all wrong** | 7 | 17 | 75 |

After: every case is on the diagonal (sk 68 / 18 / 47, ru 65 / – / 28, et 51 / 9 / 24; all 184 / 27 / 99).

## What caused each failure, and the fix

### Typed answers

- **Format characters (27 false negatives, all three languages).** `normalizeAnswer` dropped straight quotes but not ‘ ’, and kept U+200B (zero-width space) and U+00AD (soft hyphen). Both are invisible and arrive when a word is copied from a web page or a phone keyboard's suggestion. They are now stripped with the other invisible format characters, and ‘ ’ go with the other quotes.
- **Slovak forms that differ only by a mark (8 false positives).** _mestá_ typed as _mesta_ got partial credit as "accents only", but _mesta_ is the genitive singular and _mestá_ the nominative plural: the mark is the ending. The same holds for _detí_ / _deti_, _dní_ / _dni_ and _spi_ / _spí_. `compareAnswer` now checks `isOtherMarkForm`: when the unmarked form a learner typed is itself another form of a word in the lexicon, it is wrong, not accents. The 527 pairs are generated from the lexicon into `src/core/mark-forms-data.ts` (`bun scripts/eval-grading.ts --write-mark-forms`), and the eval fails when that file is out of date.
- **Variant sets that were too broad (7 false positives).** `src/core/variants.ts` listed _akoby_ = _ako by_, _pokiaľ_ = _dokiaľ_, _teraz_ = _nateraz_ and _stále_ = _stále ešte_ as two-way equivalents. They are not synonyms: _akoby_ is "as if" and _ako by_ "how would"; _dokiaľ_ is "until". These were removed. _opätovne_ (repeatedly) is accepted for _opäť_ (again) only one way, in `SLOVAK_STAND_INS`, because the reverse changes the meaning.
- **Punctuation inside a cloze (5 false negatives).** "zase, prší" for the gaps _zase prší_ was wrong because only punctuation at the ends of the answer was stripped. Punctuation between the words is now stripped too, since a cloze grades words, not commas.
- **Russian ё, stress marks, Latin lookalikes and й (18 errors).**
  - _ещё_ typed as _еще_ got accents, but Russian print writes е for ё in ordinary text, so it is exact ([Wikipedia, "Yo (Cyrillic)"](https://en.wikipedia.org/wiki/Yo_(Cyrillic)), usage section).
  - A pasted stress mark (_шко́лу_) got accents. Stress marks are a teaching aid and never part of the word, so U+0300 and U+0301 are removed.
  - A Latin _o_, _a_, _c_ or _x_ typed on a Cyrillic layout was wrong. One Latin letter in an otherwise Cyrillic word is now mapped to its Cyrillic twin. The original class `[acepxyk]` was missing _o_, the most common slip.
  - _мои_ for _мой_ got accents, because NFD split й into и plus a combining breve and the breve was folded away as an accent. й is a separate letter, so Russian answers are compared without folding marks.

### Listen dictation

`gradeListen` accepted only the single word in the blank or the whole sentence, so typing the phrase around the blank (_do školy_ for _školy_, _пью чай_ for _чай_) was wrong, and _dve-tri_ heard as _dve tri_ was wrong. It now splits the typed text on spaces and hyphens and compares it with every run of sentence words that covers the blank, keeping the best verdict. A run that misses the blank (_dám si_) is still wrong. _d'alej_ typed with an apostrophe for ď now gets accents instead of wrong, because an apostrophe inside a word is kept and then folded like the mark it stands for.

### Build word order

`sameSentence` demanded the exact order, so _Idem do školy zajtra._ for _Zajtra idem do školy._ was wrong (8 false negatives). Slovak and Russian both allow a time, place or frequency adverb at the start or the end. It now accepts one movable adverb moved between the two ends (`MOVABLE_ADVERBS`), unless the move would put a clitic first (_Sa učím teraz_ stays wrong: _sa_ cannot open a Slovak sentence).

### Listen causes

The cause reader had only Slovak rules, so Russian and Estonian misses were filed as slips, endings or "word missed" (28 of 56 wrong). Added, each with its own cause on My mistakes:

- **Russian vowel reduction** (_харашо_ for _хорошо_, _шкалу_ for _школу_): unstressed о is said like а and е like и, so writing it as heard is spelling ([Wikipedia, "Vowel reduction in Russian"](https://en.wikipedia.org/wiki/Vowel_reduction_in_Russian)). It is not counted on the last letter, where о/а is usually a case ending.
- **The Russian soft sign** (_писмо_ for _письмо_): hearing.
- **Russian voicing and assimilation**: _хлеп_ for _хлеб_ and _друк_ for _друг_ (final devoicing), and _севодня_ for _сегодня_ (the г said as в in -ого/-его and сегодня). Spelling, as in Slovak.
- **Estonian quantity** (_koli_ for _kooli_, _Tallinas_, _home_ for _homme_, _leipa_ for _leiba_): Estonian has three degrees of length, and a short, long or overlong vowel or consonant is a hearing difference that can change the word ([Wikipedia, "Estonian phonology", quantity](https://en.wikipedia.org/wiki/Estonian_phonology#Quantity)).
- **Estonian vowels** (_hasti_ for _hästi_, _tool_ for _tööl_, _lähän_): õ ä ö ü heard as a o u e.
- **Slovak diphthongs** (_chleb_ for _chlieb_): ie, ia, iu and ô reduced to a plain vowel are hearing, not an ending.
- **Small words in Russian and Estonian** (в, на, и, не; ei, on, ja): a dropped one is "small word", as it is in Slovak.
- **A tighter split between ending and slip.** A change is an ending only when the stem is at least two letters and both tails are real endings in that language, so _stanixa_ is a slip and _domy_ an ending. A doubled letter (_tomm_) is a key repeat, so a slip. The language is taken from the course tag, or guessed from the sentence: Cyrillic is Russian, and õ ö ü or a common Estonian word means Estonian.

### Distractors

- **Synonyms offered as wrong options (11, Slovak).** _kamarát_ was a wrong option for _priateľ_, and _oblečenie_ for _šaty_. `wordOptions` only removed options with the same spelling. It now drops any pool word whose gloss shares a sense with the answer's (`glossSenses`, which splits a gloss on commas, semicolons and "/", and drops "to" and articles).
- **A Build bank extra that was already in the sentence (4, Slovak).** In _Čašník, účet, prosím._ the extra _Účet_ duplicated a token, so the learner could not tell which tile was extra. An extra is now dropped when its bare form is a sentence token, or when it grades exact against one.
- **Another translation of the same sentence (1, Estonian).** _Valge lumi sajab._ is in the fixture lexicon twice, translated "White snow is falling." and "White snow falls.", and the second was offered as the wrong meaning. Meaning options now skip candidates whose sentence has the same key, and `chooseOptions` takes their translations as `sameAs`. Meanings are compared by `meaningKey` (`src/core/meaning-key.ts`), which expands contractions and drops articles and end punctuation.

## Held-out check

17 cases written after the fixes and not in the suite:

| Expected | Typed | Verdict |
| --- | --- | --- |
| _vína_ | _vina_ | accents |
| _ženou_ | _zenou_ | accents |
| _platíme mesačne_ | _platime mesacne_ | accents |
| _chýba_ | _chyba_ | accents |
| _mestá_ | _mesta_ | wrong |
| _ďakujem_ | _dakujem_, _d'akujem_ | accents |
| _Ещё_ | _еще_ | exact |
| _мой_ | _мои_ | wrong |
| _hästi_ | _hasti_ | accents |
| _zase_ | _zasa_ | exact |
| _opätovne_ | _opäť_ | exact |
| _opäť_ | _opätovne_ | wrong |
| Listen _si kávu_ | _si kavu_ | accents |
| Listen _kávu_ | _dám si_ (misses the blank) | wrong |
| Build _Teraz sa učím._ | _Sa učím teraz._ (a clitic first) | not accepted |
| Build _Idem domov teraz._ | _Teraz idem domov._ | accepted |

16 of the 17 are graded as a teacher would. The open one is _vina_ for _vína_: _vina_ is its own word (guilt), and a strict teacher would mark it wrong, but it gets accents because the mark-form rule only knows pairs that are two forms of one word in the lexicon (_mesta_ and _mestá_ are both forms of _mesto_). Adding pairs of different words would also catch real slips, so it was left as it is.

## Limits

- **The cases are the author's.** No learner logs were sampled, because the real profile under `data/` is never opened by tests or evals. The next step is to replay the `stretch` and verdict fields from a real Listen log through the eval.
- **Russian and Estonian lexicons are fixtures.** Their distractor checks run on 99 lessons each from `scripts/fixtures/languages/`, not on a learner's built lexicon.
- **Mark forms are Slovak only.** Russian answers keep every mark, so _мой_ and _мои_ are already apart. Estonian ones do not: the fixture lexicon has three pairs of different words that differ only by a mark (_üks_ one and _uks_ door, _koht_ place and _kõht_ stomach, _nagu_ like and _nägu_ face), and typing one for the other gets accents, the same open case as _vina_ for _vína_. The Estonian lexicon is built per learner in `data/`, which `compareAnswer` does not read, so a fix needs the lexicon passed to the grader.
- **Word order is one rule.** Build accepts one movable adverb moved between the two ends. Other free orders (subject after the verb in a question, a fronted object) are still graded wrong.
