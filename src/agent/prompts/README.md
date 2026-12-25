# Prompt fragments

The chat's instructions are these files, joined with `---` separators by `tutorInstructions` in `src/agent/instructions.ts`:

1. `chat/` — every numeric-prefix fragment, sorted by filename: `10-chat.md` (a reply, grading, the record calls, drawings, the app's lessons, the learner's files) and `12-practice-widgets.md` (the quiz, order and match fences).
2. `language/10-<profile>.md` — only the active language profile's doctrine (bridges, spelling and sound, the checks and the known wrong rules for that language). A language added from the app supplies `curriculum/<profile>/prompt.md` instead.
3. `shared/` — only `10-voice.md` and `15-accuracy.md` (the `SHARED_WITH_THE_CHAT` list).

Not composed into the chat:

- `chat/tutor-unit.md` has no numeric prefix; `src/server/turn/agent.ts` appends it to a chat that runs one course unit.
- `drawing/10-drawing.md` is the drawer's own prompt, read by `src/server/drawing.ts` when the chat calls `draw`.
- `shared/16-mental-model.md` and `shared/40-formatting.md` are not in the chat's shared list.

Rules for adding a fragment:

- A numeric prefix (`\d+-*.md`) is what puts a file into the composition; this README and `tutor-unit.md` never enter the prompt.
- Every composed fragment is in context on every turn: state each rule once, in the one fragment it belongs to, and measure the prompt with `npx tsx scripts/audit-tutor-prompts.ts`. `tests/instructions.test.ts` holds the size limits.
- Reference tool names and input fields verbatim; they must match the tool schemas.
- A rule for one language goes in its `language/` file, not in `chat/`.
