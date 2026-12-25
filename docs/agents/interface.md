# Interface rules

Every screen follows these. Read them before you change one; `CLAUDE.md` holds the short list. A new visual rule goes here, with one line there if it applies everywhere.

## Building blocks

| Need | Use |
| --- | --- |
| Page title | `q-title` (`app/quiet.css`): 34 px on a computer, 28 px on a phone |
| Button | `Button` (`components/ui/button.tsx`), `q-btn`, or the lesson buttons in `components/ui/learn-buttons.ts` |
| Dialog | `Modal` (`components/ui/modal.tsx`): keeps Tab inside, closes on Escape, returns the focus |
| Dialog with fields | `FormDialog` (`components/ui/form-dialog.tsx`) |
| Yes-or-no question | `ConfirmDialog` (`components/ui/confirm-dialog.tsx`) |
| Section that opens | `Fold` (`components/ui/fold.tsx`), never a bare `<details>` triangle |
| Missing or failed page | `BlankPage` (`components/blank-page.tsx`) |
| Date or time | `dateWords` (`src/core/date-words.ts`): American English order, 24-hour clock, never the browser's locale |
| Model or provider name | `components/model-names.ts`, never a raw id |
| Thinking level | `thinkingLabel` (`components/thinking-default.ts`): Off, Minimal, Low, Medium, High, Extra high, Max |
| Color | the tokens in `app/styles/palette.css`, each with a Day and a Night value |

## Layout and controls

- **Learning navigation.** Today, Path and Progress sit together in the sidebar. Their tab row shows only when the sidebar is folded or in a drawer. Labels stay the same whatever is selected.
- **Form dialogs.** Title, fields and actions share 16 px gutters on a phone and 24 px on a computer. The body scrolls between the header and the footer, with no divider above the actions. Errors and status go above the actions. The primary action is last, on the right, with 8 px gaps on a phone and 12 px on a computer. Shorten a long label on a small screen and keep its accessible name. Check the filled, busy and error states at 320, 390 and 1280 px with `--check-layout`.
- **Touch targets.** A control keeps its visible size on touch, and an invisible tap area brings it to at least 44 × 44 px. Buttons stay 36 px high on every device. `.q-btn`, `.q-segc` segments, `.q-cov-remove`, `Button` and the lesson buttons have the tap area already; give any other control with a visible fill or border `q-hit`, not `pointer-coarse:h-11`, `min-h-11` or `size-11`. A borderless icon or text button may grow. `--check-layout` reports a tap area under 44 px (`touch-target`) and a filled single-line button above 40 px on touch (`touch-thick`).
- **Typed fields.** `Input` or `Textarea` from `components/ui`, with a visible label. A bare `.q-field` has safe padding and is at least 44 px high; an override keeps both. Check the computed padding at both widths.
- **Icon beside text.** In a centered row the text next to an icon sits in a `cap-center` label (`CapLabel`, or the class on an existing span), so the icon centers on the letters. `Button` and the sidebar rows do it for you. A `cap-center` label never gets `truncate`; use `overflow-x-clip text-ellipsis whitespace-nowrap`. `node scripts/icon-align-check.mjs <sandbox url>` fails above 0.5 px.
- **Persistent playback.** It lives beside the scrolling page in the shared shell, with space reserved so the last row stays reachable. `stopPageSpeech()` cleans up a page; `stopSpeaking()` is an explicit stop or competing audio. Check leaving and coming back during a clip and during a silence.
- **The pen is the tutor.** Where Lanna writes or the tutor acts, the icon is `PenLineIcon`. No robots and no sparkles.
- **Provider marks.** Every provider or service gets its own mark in `components/settings/provider-icons.tsx` in the change that adds it, never the letter fallback. A brand color that disappears at Night follows `currentColor`.
- **Practice widgets in chat** (`public/declare/widgets/*.declare`). Drawn with the `--q-*` palette the chat passes in live, tiles shaped like `OptionTile`, Geist from `public/declare/fonts/`, and no hex beyond the Day defaults in `kit.declare`. A new drill is a fixed widget plus a data-only fence, its report built and checked in `src/core/practice-widgets.ts`.

## Color beside teal

Teal is the one action color. Two places have more:

- **Story covers**: ink scenes with loose washes in four low-chroma hues (`--q-wash-ochre`, `-rose`, `-sage`, `-sky`) and one teal patch on the thing the story is about. The story writer picks the scene (`cover`). How one is drawn and reviewed: the `ink-drawing` skill, "Story covers".
- **Color words**: in a Colors unit the cue is a dab of paint (`PaintSwatch`, `--q-paint-*`, `src/core/color-words.ts`) in place of the English.

## Word pictures

A vocabulary rep shows a picture in place of the English only through `pictureFor` (`src/core/word-pictures.ts`): paint for colors, and ink scenes in `components/lesson/<set>-scene.tsx` for weather, food, home, nature, animal, body, transport and clothes. Each set is mapped only in its own units (`SCENE_SETS`), and within one unit a scene stands for one word.

A scene ships only after a blind review scores it 4 of 5 or better and both reviewers name the word. These keep the English, because no picture means only them:

- weather, sky, cold, warm, hot, umbrella; príroda (nature in general);
- meat, categories (zelenina, ovocie), sugar, food in general, the meal words, sai, and Estonian tee (its sentences mostly mean "do" or "way");
- kitchen, bathroom, plate, flat, room, home (kodu), wall, floor;
- head, leg, telo, throat and the illness words; station, airport; clothes in general.

Render a set: `npx tsx scripts/word-picture-sheet.tsx <dir> <weather|food|home|nature|animal|body|transport|clothes> [scene,...]`.
