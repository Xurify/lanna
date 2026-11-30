# Slovak textbooks against the slovak-language skill

Question: what do published Slovak textbooks teach that the skill the tutor reads (`.claude/skills/slovak-language`, through `slovak_reference`) leaves out or gets wrong? The accuracy eval ([slovak-accuracy-eval.md](slovak-accuracy-eval.md)) had already found two: `adjectives-pronouns-numerals.md` did not say that plural-only nouns take `dvoje`, and `syntax-and-style.md` said only to "avoid" a clause-initial `som`. This audit went looking for more of the same kind.

Date: 2026-11-29.

## Sources

| Book | Level | Read |
| --- | --- | --- |
| Renáta Kamenárová et al., _Krížom-krážom: Slovenčina A1_ (Studia Academica Slovaca, 2007) | A1 | all lessons |
| _Krížom-krážom: Slovenčina A2_ | A2 | all lessons |
| _Krížom-krážom: Slovenčina B1_ | B1 | all lessons |
| _Krížom-krážom: Slovenčina B2_ | B2 | all lessons |
| James Naughton, _Colloquial Slovak_ (Routledge) | A1–B1 | all 16 lessons |
| _Learn Slovak in 4 months_ (a self-study guide in Markdown) | A1–A2 | all |
| _Krížom-krážom: Slovenčina A2_, 2012 edition | A2 | all, second pass only |
| _Cvičebnica A1+A2_ (workbook) | A1–A2 | all, second pass only; the scan stops before the answer key |

Two more files in the folder were not read: `roz-1__.pdf` is an article on legal history, and `Compressed/` holds copies of the books above.

The books are the owner's copies and stay out of the repo. Only short quoted examples appear below.

## Method

1. The Krížom-krážom volumes are scans with no usable text layer. Pages were rendered at 200 dpi (pymupdf) and read with the Windows OCR engine's Slovak model (`Windows.Media.Ocr` through the `winrt` Python packages), into a scratch folder outside the repo. _Colloquial Slovak_ had a text layer.
2. Pure listening and exercise pages were skipped using each book's table of contents.
3. Ten Haiku agents (`claude-haiku-5-5`, high effort) each took about half a book. For every topic a lesson teaches, the agent grepped `SKILL.md` and `references/*.md` and reported only gaps, contradictions or vague wording, with book, page, a quoted example and the reference line. An agent looked at the page image whenever the OCR text was unclear.
4. Each finding was checked against a second book or a second agent before it went in. A finding seen in one book only went in when it is standard textbook grammar (checked against the normative handbooks the skill already cites); otherwise it is listed below as not added.
6. Every edit was then checked against a dictionary or a language-advice source. The aspect labels and the genitive plural of `dvere` were checked against the Krátky slovník slovenského jazyka ([slovnik.juls.savba.sk](https://slovnik.juls.savba.sk/)). Its bot check stops plain HTTP fetches, so a headless browser read the entries. Other points were checked as follows:
   - `naňho`: the TASR language column ([teraz.sk](https://www.teraz.sk/slovensko/slovencina-nemame-cas-nanho-ci-na/337358-clanok.html)).
   - Vocalized prepositions: TASR again ([teraz.sk](https://www.teraz.sk/slovencina/slovencina-kedy-vokalizujeme-predlozk/399385-clanok.html)).
   - Hard and soft `l`: _Slovenská reč_ 2019/2 ([juls.savba.sk](https://www.juls.savba.sk/ediela/sr/2019/2/sr19-2.pdf)).
   - `pánu` / `pánovi`, `svoj` and `vajíčok`: Jazyková poradňa ([q/896](https://jazykovaporadna.sme.sk/q/896/), [q/2645](https://jazykovaporadna.sme.sk/q/2645/), [q/694](https://jazykovaporadna.sme.sk/q/694/)).
5. Why each gap exists was traced (W7) to one of three causes: **never covered**; **covered only in a chapter `slovak_reference` does not offer** (`advanced-forms-and-usage`, `discourse-and-verb-precision`, `pronunciation-and-usage`, `morphology-reference` are not in its list); or **worded too vaguely** to stop the error.

## Findings and the edits made

Pages are printed page numbers. "Follow-up review" marks gaps found when the edits were rechecked against the dictionary and advice sources, with no single book page. A1 = Krížom-krážom A1, and so on; Coll. = _Colloquial Slovak_; L4M = _Learn Slovak in 4 months_.

| Finding | Seen in | Type | Why the skill lacked it | Edit |
| --- | --- | --- | --- | --- |
| `odo mňa, bezo mňa, cezo mňa, nado mnou, podo mnou, predo mnou` (`-o-` before `mňa`, `mnou`) | A1 75, A2 92 and 192, B1 142, Coll. 146 | gap | never covered: only `zo mňa`, `so mnou` | `orthography-and-punctuation.md` §3 row; pointer in `adjectives-pronouns-numerals.md` §2 |
| `naňho` for any animate masculine, a male person or a male animal (`Pes? Čakám naňho.`); `naň, preň, oň, zaň` for an inanimate masculine or a neuter | A1 75, B1 142; TASR | vague | the contracted-forms line gave only `naňho` with no rule | `adjectives-pronouns-numerals.md` §2 |
| `dvoje dvere, troje nohavice`; from four the genitive (`štvoro dverí`) | the eval; nouns.md | gap | covered only in `advanced-forms-and-usage.md`, not offered, and one line in `nouns.md`, not in the numerals chapter the tool names for numbers | `adjectives-pronouns-numerals.md` §5 |
| A clause-initial auxiliary or clitic (`*Som to videl`) is an error; the copula `Som unavený.` is fine | the eval | vague | "avoid" read as style advice | `syntax-and-style.md` clitics paragraph |
| Experiencer verbs split by case: `Baví ma to`, `Zaujíma ma`, `Hnevá ma` (accusative) vs. `Páči sa mi`, `Chutí mi` (dative) | B1 77 | wrong | the line said experiencers "use dative", with accusative only for body sensations | `syntax-and-style.md` |
| `ô` is [u̯o], diphthong values, `ou`, `au`, `eu`; minimal pairs `rad/riad`, `podá/pôda` | A1 12, Coll. 4–5 | vague | the diphthongs were listed as long with no sound value | `phonology-and-orthography.md`, `pronunciation-and-usage.md` |
| Unaspirated `p, t, k`, trilled `r` | Coll. 5 | gap | never covered | same |
| Voicing: `kde` [gďe], `prosba` [prozba], `včera` [fčera], none before `v` (`svoj`), across words before a vowel or sonorant (`s matkou` [zmatkou]) | Coll. 7 | vague | "voicing assimilates in clusters" with no direction or word-boundary rule | `phonology-and-orthography.md` |
| Hard `l` before `e, i` is what most speakers say, and soft `ľ` is the codified norm to teach; hard `ten, teraz, teda, vtedy, jeden` and adjective endings (`mladé`) | Coll. 6 | vague | `orthography-and-punctuation.md` listed `l` as soft with no note, and gave no native exceptions | `orthography-and-punctuation.md`, `phonology-and-orthography.md` |
| Genitive plural with `-o-`: `vajíčok, chalúpok, paradajok` | Coll. 137 (twice) | gap | the table had only `-ie-`, `-e-` | `nouns.md` §4 |
| `k pánu Novákovi` before a name or title, with `pánovi` equally correct | Coll. 216; Jazyková poradňa q/896 | vague | only `pánovi` | `nouns.md` names |
| `sám` declined: `samého, samému, samom, samým, samej, samu, samou` | B1 216 | gap | nominative only | `adjectives-pronouns-numerals.md` §4 |
| `svoj` never in the subject | A2 36 and 192 | vague | only its forms | `adjectives-pronouns-numerals.md` §3 |
| `ktokoľvek`, `čokoľvek` decline: `kohokoľvek, s čímkoľvek` | B1 57 | gap | lemmas only | `adjectives-pronouns-numerals.md` §4 |
| `rád` + verb, `Nerád čítam` / `Nečítam rád`; `chutiť` for taste; `páčia sa` agrees with the thing | A2 23, 30 and 51 | gap; `pronunciation-and-usage.md` wrong | the like rows had `mať rád` and `páčiť sa` only; "use `mať rád` for things" contradicted its own `páčiť sa` example | `foundations-and-core-communication.md`, `valency-and-prepositions.md`, `pronunciation-and-usage.md` |
| Feminine nationalities and jobs: `Poliak → Poľka`, `Nemec → Nemka`, `sudca → sudkyňa`, `úradník → úradníčka` | A1 25 and 54 | gap | only `Slovák/Slovenka`, `Američan/Američanka` | `foundations-and-core-communication.md` |
| `byť` / `stať sa` + instrumental for a role | Coll. 115 | gap | `stať sa` was in `lexical-choice-and-interference.md` only | `valency-and-prepositions.md` §1 |
| Prepositions `proti, voči, blízko, neďaleko, uprostred, namiesto, vrátane, pomocou, prostredníctvom`; `za` as a rate (`100 km za hodinu`); time with `o`, `na` and a bare accusative (`tento rok`, `dve hodiny`) | A1 76, A2 52 and 92, B1 43, 77 and 118 | gap | never covered | `valency-and-prepositions.md` §1, §4, §5 |
| Verb frames: `dúfať v`, `šetriť na`, `túžiť po`, `rozmýšľať nad`, `uprednostňovať pred`, `hádať sa s`, `slúžiť`, `vyhovovať`, `vyhýbať sa`, `tykať` + dative; `dožiť sa`, `najesť sa`, `napiť sa` + genitive | B1 40, 43, 58, 77 and 124; B2 19 | gap | never covered | `valency-and-prepositions.md` |
| Reported questions keep the question word (`Opýtala sa, kam ide.`) | A2 112 | vague | "indirect speech uses `že` or `či`" | `syntax-and-style.md` |
| A direct question can open with `či`, marked as doubtful or insistent | L4M | wrong | "`či` belongs in embedded clauses" | `grammar-core.md` |
| `Ahojte`, `Čaute`, `Vitaj / Vitajte` | L4M | gap | singular forms only | `spoken-slovak-and-variation.md` |
| Connectives: `tak, že`; `a tak`; `aj tak`; `práve preto`; `bez toho, aby`; `okrem toho, že`; `napriek tomu, že`; `čo sa týka`; `čím – tým`; `akoby`; `namiesto toho, aby`; `ba aj`, `ba ani`; `ako – tak aj`; `najskôr – potom` | B2 24, 63, 104, 146, 171 and 172 (two agents) | gap | never covered; the chapter that has connectives is not offered by the tool | `discourse-and-verb-precision.md` §2–3 |
| Body care: `Češe sa.` vs. `Češe si vlasy.` | B1 83 | gap | never covered | `discourse-and-verb-precision.md` §4 |
| `na-`, `za-`, `po-` + `sa/si` with no aspect partner: `najesť sa`, `začítať sa`, `zatancovať si`, `posedieť si` | B1 124, B2 100 | gap | never covered | `discourse-and-verb-precision.md` §4 |
| Verbs with both aspects (`absorbovať, šokovať, venovať, obetovať`) and verbs with one (`pozostávať, vplývať, týkať sa, dúfať`; `zmestiť sa`, `darovať`; imperfective `varovať`, `prekážať`) | B1 40 and 54, B2 215; KSSJ | vague | "check the dictionary label" with one example | `aspect-and-motion.md` §1 |
| `pred-` (`predbehnúť`, `predísť chybe`), `ubehnúť` for time, `roz-` / `z-` + `sa` (`rozbehli sa`, `zbehli sa`) | B2 35, 43 and 44 | gap | the prefix table lacked them | `aspect-and-motion.md` §5 |
| `byť` passive with the agent in the instrumental, formal | B1 155 | gap | only in `advanced-forms-and-usage.md`, with no agent | `advanced-forms-and-usage.md` §2 |
| Weather verbs with no subject (`Prší. Pršalo.`, never `*To prší`); `oplatí sa`; `platiť` 'be valid' | A2 140 and 196, B2 55 | gap | never covered | `advanced-forms-and-usage.md` §5 |
| `radiť sa o` + locative; `stretnúť` + accusative vs. `stretnúť sa s` + instrumental; `porada`, not `míting`, for a work meeting; `päť dolárov, korún, libier` | A1 94, 106, 121 and 172 | gap; the `byť` + role line too narrow | never covered; `stretnúť (sa)` gave no case | `valency-and-prepositions.md`, `lexical-choice-and-interference.md`, `adjectives-pronouns-numerals.md` |
| `ukradnúť` the thing, `okradnúť` the person, `vykradnúť` the flat | B1 157 | gap | never covered | `lexical-choice-and-interference.md` |

| Ordinary aspect pairs the books use: `vyhýbať sa / vyhnúť sa`, `podliehať / podľahnúť`, `slúžiť / poslúžiť`, `páčiť sa / zapáčiť sa`, `vyhovovať / vyhovieť` | follow-up review; KSSJ | gap | the pair list lacked them | `aspect-and-motion.md` §1 |
| Conditions and degree: `iba ak`, `pod podmienkou, že`, `vzhľadom na to, že`, `podľa toho, aký`, `toľko – koľko`, `akokoľvek` | follow-up review | gap | never covered | `discourse-and-verb-precision.md` §3 |
| `plakať za`, `priznať sa k`, `mať vzťah k`, `ozvať sa` + dative | follow-up review | gap | never covered | `valency-and-prepositions.md` |
| `štvoro dverí` or `štvoro dvier` | KSSJ | vague | gave `dverí` only, though both forms are standard | `adjectives-pronouns-numerals.md` §5 |

## Corrected after the dictionary check

The first draft of these edits had two wrong claims, and both are fixed:

- It listed `varovať` as a verb with both aspects, but KSSJ labels it imperfective only (nedok.).
- It gave `darovať` as an example of the same, but KSSJ labels it perfective only (dok.).

Both are now named as one-aspect verbs. The first draft also said "a learner is never wrong with hard `l`". That contradicts the codified norm, so the line now says to expect hard `l` in speech and to teach soft `ľ`.

## Checked and not added

- A surname in `-o` declining like `Botto → Bottu` (Coll.): one book, and the skill's name table already covers the common types.
- `vracať → vraciam` as a general rule (Coll.): `čakať → čakám` contradicts a simple rule; the verb tables already list the pattern by verb.
- When `-ami` becomes `-mi` (Coll.): one book, and no clear rule given.
- That the past conditional is "formal" (Coll.): the skill's description is closer to current usage.
- `prežiť` and `zažiť` with the genitive (B2): they take the accusative (`prežiť vojnu`); only `dožiť sa` takes the genitive, and that went in.
- Passive participle aspect pairs (`vyšetrovaný / vyšetrený`, B1) and idioms with case frames (B2): minor.
- Claims in _Learn Slovak in 4 months_ that the skill rightly contradicts: that the vocative is extinct, `mať` as a past auxiliary, a strict verb-second rule, adjective plurals in `-í` only.

## Second pass: every page through Tesseract (2026-11-29)

The first pass read the Windows OCR text of chosen lessons and looked at page images where it was unclear. The second read every page of the six scanned books as text:

- **OCR:** Tesseract 5.4 with the `slk` model, pages rendered at 300 dpi with pymupdf. A page where fewer than 55% of the characters came out as letters was read again with `--psm 6` (one block of text), which recovers most tables and grammar boxes. 1,295 pages in all, into a scratch folder outside the repo.
- **Comparison:** eight Haiku agents (`claude-haiku-5-5`, high effort), one per book or half book. Each read the findings above first, grepped `SKILL.md` and `references/*.md` for the Slovak forms of every rule a page teaches, and reported at most twelve gaps with page, quote and grep result.
- **Check:** every reported gap was grepped again by hand. A gap went in only when the grep found nothing and the form is standard Slovak beyond doubt. Agents reported 52 points; 14 rows of them went in, below.

| Added | Book, page | Reference |
| --- | --- | --- |
| Nationality plurals: `-an → -ania`, but `Talian → Taliani`; `Maďari`, `Rusi`, `Francúzi`. The old rule predicted _Talianania_ | A1 p56, Cvičebnica p58 | `nouns.md` |
| Genitive plural `-í` for `-ňa`, soft-consonant feminines and `-e`, `-ie`, `-um` neuters; `-isko → -ísk`, `-ictvo → -íctiev` | B1 p118 | `nouns.md` |
| `-ka` genitive plural: `-ie-` after a short vowel (`priateliek`), `-o-` after a long one (`kamarátok`). The old text said only "mostly after a long syllable" | A2 2012 p84 | `nouns.md` |
| Vowel-final male foreign names follow `kuli` (`Agassiho`); `-skij`, `-oj` surnames follow `pekný` (`Dostojevského`) | B2 p159 | `nouns.md` |
| A reported command is `aby` + past form (`povedala synovi, aby prišiel`) | A2 p112 | `syntax-and-style.md` |
| Genitive frames: `opýtať sa` + person, `dočkať sa`, `vzdať sa`, `zľaknúť sa`, `dopustiť sa`, `zdržať sa` | A2 p89, B1 p117, B2 p169, p241 | `valency-and-prepositions.md` |
| Dative + accusative (`dať niekomu niečo`), dative or `pre` + accusative for benefit (`uvariť deťom` = `pre deti`), `ďakovať`, `platiť niekomu za` | A2 2012 p42 | `valency-and-prepositions.md` |
| `tráviť čas` + instrumental, `stotožniť sa s`, `mať niečo spoločné s` | A2 p30, B1 p178, B2 p235 | `valency-and-prepositions.md` |
| Fourteen prepositional frames: `pozvať na`, `považovať za`, `obviniť z`, `hlasovať za`, `kandidovať na / do`, `investovať do`, `pozostávať z`, `žiť z`, `zaobísť sa bez`, `podieľať sa na`, `zakladať si na`, `oprieť sa o`, `brať ohľad na`, `klásť dôraz na` | A1 p81, B1 p55, p117, p178, B2 p135, p142, p222–p243 | `valency-and-prepositions.md` |
| The verbal noun after `mať rád`, `zaujímať sa o`, `tráviť čas` (`Mám rád čítanie.`) | A2 p30 | `verb-forms.md` |
| `a predsa` (and yet) | B1 p144 | `discourse-and-verb-precision.md` |
| `priplatiť`, `splatiť`, `podplatiť`, `predplatiť` | B2 p55 | `discourse-and-verb-precision.md` |
| `školenie` (work) vs. `tréning` (sport) | A1 p117 | `lexical-choice-and-interference.md` |
| Agent suffixes `-ár/-iar`, `-ista`, `-ač`, `-ič`, `-ca` | B2 p31, B1 p153 | `morphology-reference.md` |

Not added: single vocabulary items with no rule behind them (season adjectives, `málokedy`, `v hotovosti`, `osobitne`, `liečebný`/`liečivý`, `fanúšik`, `pripiť na`); points the skill already covers under other words (`po slovensky`, `oči`/`uši`, the past of `smieť` and `musieť`); and points where the OCR hid the deciding form or the usage is not settled (`žeby`, `nato, aby`, `niesť` vs. `nosiť`, `oboje`, `koní`).

## Where the edits live

The edits were made in slovak.wiki, the skill's source of truth, and synced here with `npm run skill:sync`.

Two earlier eval edits had never reached slovak.wiki, and slovak.wiki had since changed its own wording. They were merged in three ways. The sync had stopped working for a separate reason: this repo writes Markdown tables compact, while slovak.wiki's formatter pads them, so every file looked edited here. The sync now compacts tables on both sides before it compares them.

`slovak_reference` now also offers `discourse-and-verb-precision` and `advanced-forms-and-usage`. Several of these gaps sat in those two chapters, where the tutor could not reach them.

## What is not done

- The second-pass set (`EVAL_SET=second`) covers most of the 14 rows; the frames for _dočkať sa_, _vzdať sa_, _hlasovať_ and the _platiť_ prefixes have no item ([slovak-accuracy-eval.md](slovak-accuracy-eval.md)).
- The Cvičebnica scan ends before its answer key, so its exercises were read without their answers.
- OCR misreads were caught by agents checking page images where the text was unclear, not by a full proofread. Every example in the edits was checked against Slovak grammar, not only against the OCR.
