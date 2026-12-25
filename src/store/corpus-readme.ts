const ROOT = `# Lanna data

Everything the app generates or the learner produces lives in this folder,
in open formats (JSON, JSON Lines, MP3). Nothing here is regenerated when it
already exists: audio is spoken once per sentence, a repeated "Why?" reopens
its chat, and every lesson, answer and tutor turn is written down. This folder
is the corpus for whatever you build next.

## Where things are

| Folder / file | What it holds | Format |
|---|---|---|
| \`audio/\` | Every spoken clip, named after its text, with \`index.jsonl\` listing text, voice, engine and date per clip | MP3 + JSON Lines |
| \`profiles/<language>/\` | Everything about learning one language (one folder per language) | see its README |
| \`languages/<language>/\` | A language added from the app: its words, sentences, tutor segment and grammar map | |
| \`profiles/slovak/chats/\` | Every tutor session: Learn, Talk, Story, Why?, Practice. Full transcript, tool calls, token usage per turn | one JSON per chat |
| \`profiles/slovak/chats/trash/\` | Sessions you deleted in the app. Kept here, never destroyed | one JSON per chat |
| \`profiles/slovak/lessons/\` | Every finished lesson and blitz: every sentence shown, your answer, the verdict, the hint used | JSON Lines per day |
| \`profiles/slovak/lessons/why-index.json\` | Which chat answered "Why?" for which sentence, so the question is paid for once | JSON |
| \`profiles/slovak/stories/\` | Every graded story episode written for the Read task, with every word glossed, the questions and what it cost; \`index.jsonl\` lists them, \`reads.jsonl\` logs every reading | JSON + JSON Lines |
| \`profiles/slovak/media/\` | YouTube videos, TikTok clips and Spotify audio prepared for the Media library (downloaded tracks, clips and covers in \`audio/\`): the caption track as fetched (\`captions/\`), every line with its times, translation and glossed words, the pre-teach words and the questions; \`index.jsonl\` lists them, \`watches.jsonl\` logs every watching (lines understood on the first listen, replays, the check) | JSON + JSON Lines |
| \`profiles/<language>/watch-reps.json\` | The Watch lines to hear again in Listen: each line not understood on the first listen, its step, and the day it is next due; a line retires after three understood answers | JSON |
| \`profiles/<language>/notes.json\` + \`notes-trash.jsonl\` + \`notes-images/\` | Your notes (the Notes page): the title, the text as you wrote it (with \`[m:ss]\` time stamps), and each link with the card shown for it (title, site, short description, picture); when made and changed. A deleted note is kept in \`notes-trash.jsonl\` as it was. \`notes-images/\` holds the cards' pictures and the sites' icons, downloaded once and named by a hash of their bytes | JSON + JSON Lines + images |
| \`profiles/<language>/link-previews.json\` | The card for every link you added or mentioned in a note, by its address (title, site, description, picture, icon) and when it was looked up, so a link is looked up once | JSON |
| \`profiles/<language>/outside-listening.json\` | Listening you logged by hand outside the app (podcasts, TV, video elsewhere): the day, minutes, focused or background, and what it was. Kept apart from the measured minutes in \`progress.json\` | JSON |
| \`profiles/slovak/speak/\` | Every spoken scene from the Speak task: each line (the tutor's with its meaning, yours with how it arrived), every repair prompt, the end summary and what it cost; your own recordings in \`<id>/\`; \`index.jsonl\` lists the scenes | JSON + WAV + JSON Lines |
| \`profiles/slovak/fluency/\` | The speed strand's log: every timed re-read (words a minute) and every "say it faster" round (each pass's time, window, what was heard, how clearly it was said) | JSON Lines |
| \`profiles/slovak/review/\` | The spaced-review deck: \`cards.json\` (every card and its memory state), \`log.jsonl\` (every answer), \`meta.json\` (settings) | JSON + JSON Lines |
| \`profiles/slovak/progress.json\` | XP, days practiced, each unit's lessons and accuracy | JSON |
| \`profiles/slovak/jobs/\` | Background agent jobs (research, PDF reads) and their usage | JSON |
| \`profiles/slovak/debug/\` | Raw provider stream recordings, only when debug recording is on | JSON Lines |
| \`export/\` | Clean, app-independent snapshots made by \`npm run corpus:export\` (see below) | JSON |
| \`settings.json\`, \`profile.json\`, \`prompts/\` | Your preferences, the active language, and prompt overrides. No secrets | JSON / Markdown |

API keys are never in this folder (they live in \`auth.json\` / \`.env.local\`
next to the app).

## Getting a clean copy for reuse

\`\`\`
npm run corpus:export
\`\`\`

writes \`export/<date>/\` with one normalized file per kind of content
(sentences, lessons, dialogues, explanations, audio catalog, review history,
a usage summary) and a README describing each field. The raw folders above
stay untouched; the export is a view you can hand to another program.

## Keeping it safe

This folder is the only copy. Back it up (it is small apart from \`audio/\`).
Deleting \`profiles/<language>/\` starts that language from scratch; deleting \`audio/\`
means paying for every clip again.
`;

const AUDIO = `# audio/

Every clip the app ever spoke, kept for good. A sentence is synthesized once
per (language, voice, exact text) and replayed from here afterwards, offline.

- \`index.jsonl\`: one JSON object per line, one per clip:
  \`key\` (sha256 of language + voice + text; the cache key),
  \`lang\` (\`sk\`, \`ru\`), \`voice\` (\`female\` | \`male\`),
  \`tier\` (which engine spoke it: \`elevenlabs\`, \`edge\`, \`piper\`;
  \`unknown\` for clips moved from the old cache without a record),
  \`text\` (exactly what was spoken; \`null\` only when an old clip's text
  could not be recovered), \`file\` (path below this folder), \`bytes\`,
  \`createdAt\`.
- \`<lang>/<voice>/<text-slug>-<key12>.mp3\`: the clips, named after their
  text so you can find "dobry-den" by eye. \`unknown-<key12>.mp3\` is a
  clip whose text is not known.

To reuse: read \`index.jsonl\`, pick the lines whose \`text\` you need, play
the \`file\`. ElevenLabs clips are the best quality; filter on \`tier\`.
`;

const PROFILE = `# One language profile

Everything about learning this language. Each sub-folder has its own README
where the format is not obvious.

- \`chats/\`: every tutor session (one JSON per chat). See \`chats/README.md\`.
- \`lessons/\`: every finished lesson with every answer. See \`lessons/README.md\`.
- \`stories/\`: every story episode written for the Read task. See \`stories/README.md\`.
- \`media/\`: YouTube videos and Spotify audio prepared for practice. See \`media/README.md\`.
- \`speak/\`: every spoken scene from the Speak task, with your recordings. See \`speak/README.md\`.
- \`fluency/\`: the speed strand's log (timed re-reads, "say it faster"). See \`fluency/README.md\`.
- \`cheatsheets/\`: the phrase guides you imported under Words. See \`cheatsheets/README.md\`.
- \`review/\`: the spaced-review deck. \`cards.json\` is every card with its
  FSRS memory state; \`log.jsonl\` is one line per answer (card, what you
  typed, verdict, rating, when; on a form card also the drill its sentence
  practices, the word's gender and the slip); \`meta.json\` holds settings
  and how many new cards each day introduced.
- \`writing.jsonl\`: checked passages using repeatedly missed words: target
  words, learner text, feedback, raw model reply, model and token usage, date.
  Identical passages and target sets reuse this record. Exported as \`writing.json\`.
  Unchecked drafts stay in browser storage on the device.
- \`written-texts.jsonl\`: every text finished in Write: the prompt, what you
  wrote, the text after your fixes, each slip (what it is about, what you
  wrote, your fix, how many help steps you opened), XP, time and date. Checked
  on this device with no model call. Exported as \`written-texts.json\`.
- \`known.json\`: the words you marked as known (I know this): each word's
  slug, dictionary form and when, and \`updatedAt\`. They count as known
  wherever the app measures what you know.
- \`word-check/\`: the word check under Words. \`answers.jsonl\` is one line
  per word asked (the word, its place in the frequency order, the meaning
  you typed or null for "I don't know", the verdict, whether the
  dictionary or a model marked it, the model's note, when);
  \`sessions.jsonl\` is one line per check (how many you knew, how many
  answers nobody could mark, the estimate and its range before and after,
  what the model cost); \`history.json\` keeps the estimate of words you
  know per day with its parts (Review, marked, checked, estimated);
  \`judgements.json\` keeps every verdict a model gave on a typed meaning,
  so the same answer is never sent twice; \`open.json\` is a check in
  progress.
- \`progress.json\`: XP, streak days, and per unit how many lessons, reps and
  correct answers, plus the first-try tallies the grammar atlas and the
  tutor read (\`first\`, split \`byGender\` in Slovak and \`byForm\`, by case
  table cell, in another language).
- \`jobs/\`: background agent jobs and their token usage.
- \`debug/\`: raw provider streams when debug recording is enabled.
`;

const LESSONS = `# lessons/

One file per local day, \`YYYY-MM-DD.jsonl\`, one JSON object per line, one
per finished lesson or blitz. Each holds:

- \`id\`, \`at\` (ISO time), \`day\`, \`unit\`, \`mode\` (\`lesson\` | \`blitz\` |
  \`mixups\` | \`placement\` | \`listen\` | \`speak\` | \`fluency\`), \`ms\`.
  A Mix-ups lesson (\`mode: "mixups"\`, \`unit: "mixups"\`) drills pairs of
  words you gave one for the other; the pairs are kept in \`progress.json\`
  (\`mixups\`).
- \`xp\`, \`correct\`, \`total\`, \`perfect\`, \`queued\` (words sent to review)
- \`reps\`: every exercise in order. Per rep: \`kind\` (\`choose\`, \`type\`,
  \`build\`, \`listen\`), \`unit\`, \`slug\`, \`lemma\`, \`gloss\`, \`sentence\`
  (the full sentence), \`translation\`, \`answer\` (the blanked form),
  \`given\` (what you wrote or picked), \`verdict\` (\`exact\`, \`accents\`,
  \`wrong\`), \`assisted\` (right only after the hint), \`trigger\` (the
  preposition that decides the case, when there is one), \`options\` (the
  four choices shown), \`mixed\` (from another unit), \`again\` (a miss asked
  again at the end). On a form rep: \`gender\` (the word's dictionary
  gender), \`first\` (the first answer, before any cue: \`given\`,
  \`verdict\`, \`peeked\` when the translation was shown early) and \`slip\`
  (what a counted wrong first try got wrong: \`base\` | \`same-word\` |
  \`other\` | \`blank\`). A Speak line (\`mode: "speak"\`) is one rep per
  correction and carries \`drill\` (the case drill the slip was on) beside
  \`slip\` and \`gender\`.

\`why-index.json\` maps a (sentence, answer) pair to the chat that explained
it (\`chatId\`), with the answer you gave when you first asked and how often
the chat was reopened instead of regenerated. The explanation itself is in
\`../chats/<chatId>.json\`.

Lessons are built locally from the dictionary (no model call), so this log
is a record of what you practiced and how it went, not of paid content.
`;

const CHATS = `# chats/

One JSON file per tutor session, named by its id. Fields:

- \`title\`, \`kind\` (\`practice\` for Talk, Story, Why? and Practice; absent
  for a Learn course), \`createdAt\`, \`updatedAt\`
- \`messages\`: the full transcript in order. \`role\` is \`user\`,
  \`assistant\`, \`toolResult\` or \`custom\`; assistant \`content\` is a list
  of blocks (\`text\`, \`thinking\`, \`toolCall\`). Lines the tutor meant to be
  heard is written as \`\\\`say: …\\\`\` inside the text; those phrases are the
  ones in \`../../../audio/\`.
- \`turns\`: token usage per model turn (input, output, cache reads and
  writes, reasoning) with the model that ran it. Cost is derived from this
  at read time.
- \`tree\`: the lesson plan for a Learn course, when there is one.

\`answers.jsonl\` has one line per graded answer in a chat: \`at\`, \`chatId\`,
\`verdict\` (\`right\`, \`slip\`, \`wrong\`, \`dont_know\`), \`given\`, \`expected\`,
\`focus\`, \`hinted\` and, when the question tested a course unit, \`unit\`. My
mistakes and the weak spots read it.

\`trash/\` holds sessions deleted in the app, unchanged. Move a file back up
one level to restore it.
`;

const STORIES = `# stories/

Graded reading texts written for the Read task: episodes of an ongoing
story at your level, each paid for once and kept here for good.

- \`<id>.json\` (e.g. \`ep-003-robo-na-trhu.json\`): one episode as written.
  \`title\`, \`episode\`, \`series\`, \`level\` (the level it was written for),
  \`chapter\`, \`theme\` (the setting it was asked to use), \`createdAt\`;
  \`sentences[]\`: \`sk\`, \`en\` and \`tokens[]\` (every word with the
  dictionary's \`slug\`, \`lemma\`, \`gloss\`, \`cat\`, \`gender\`, and \`fresh\`
  when you had not met it); \`questions[]\` (in the language, three options, the
  \`answer\` index); \`newWords[]\` (the words it introduces on purpose);
  \`recap\` (one English line, used to write the next episode);
  \`coverage\` (share of running words you were expected to know),
  \`wordCount\`, \`drafts\` (2 when the first draft was too hard and was
  redone), \`usage\` (the model and tokens it cost; priced at read time in
  Settings → Spending).
- \`index.jsonl\`: one line per episode (id, title, level, theme, date, word
  count, coverage, new words, model), so the library lists without opening
  every file.
- \`reads.jsonl\`: one line per reading: \`storyId\`, \`at\`, \`day\`, \`ms\`,
  \`correct\`/\`total\` on the comprehension check, \`answers\` (the option
  picked per question, -1 = skipped), \`tapped\` (the words you looked up),
  \`queued\` (the words sent to the review deck), \`xp\`.
- \`sources/<id>.json\`: a text of your own (an article, a newsletter, a
  pasted email) as it was added: \`title\`, \`url\` and \`site\` when it came
  from a link, \`text\` (as read from the page or pasted), \`wordCount\`,
  \`sections[]\` (the text cut into parts), \`level\` (your level when it was
  added), \`difficulty\` (\`level\`: retold at your level, \`harder\`: one level
  up, \`full\`: not simplified), \`addedAt\`, \`truncated\` (the text was over
  the word limit and was cut) and \`removedAt\` (you removed it from the
  library; nothing is deleted). Each part is a story file like any other,
  named \`<id>-pNN.json\`, with \`source\` (which text and which part) and
  \`original\` (the section of your text it was written from).

The sentences' audio is in \`../../../audio/\` like every other clip.
`;

const SPEAK = `# speak/

Spoken scenes from the Speak task: a role-play said out loud with the
tutor, one file per scene, kept for good.

- \`<id>.json\` (e.g. \`sp-2026-10-28-cafe-k3f9ab.json\`): \`scene\`,
  \`sceneTitle\`, \`level\`, \`chapter\`, \`startedAt\`, \`endedAt\`, \`ms\`;
  \`turns[]\` in order: \`role\` (\`tutor\` | \`learner\`), \`text\` (in the language),
  \`en\` (the tutor's meaning), \`prompt\` (a repair prompt on your last
  line: \`yours\`, \`hint\`, \`kind\` = case | verb | aspect), \`repaired\`
  (your next line fixed it), \`via\` (\`voice\` | \`typed\`), \`audio\` (your
  recording's file name in \`<id>/\`), \`pron\` (how clearly the line was
  said: \`engine\` = azure | match, \`accuracy\`, \`fluency\`, \`completeness\`,
  \`prosody\`, \`overall\` 0–100, \`words[]\` each with \`score\`, \`error\`
  and, from Azure, \`phonemes[]\`), \`at\`; \`summary\`: \`corrections[]\`
  (\`yours\` → \`right\`, \`rule\`, \`kind\`, \`lemma\`, \`slug\`), \`keep[]\`
  (phrases worth remembering), \`note\`; \`xp\`, \`queued\` (words sent to
  the review deck), \`usage\` (the model and every call's tokens; priced
  at read time in Settings → Spending), \`pron\` (the scene's average,
  lines scored, lines clear).
- \`<id>/01.wav\`, \`02.wav\`…: your own voice, line by line, as a 16 kHz
  mono WAV. The transcript the app used is \`turns[].text\`.
- \`index.jsonl\`: one line per finished scene (lines said, prompts,
  repairs, corrections, model, XP).

The tutor's lines are spoken from \`../../../audio/\` like every other clip.
`;

const FLUENCY = `# fluency/

The speed strand: work on what you already know, against the clock.

\`log.jsonl\` holds one JSON object per line, one per round:

- \`mode: "reread"\`: a timed re-read of an episode from \`../stories/\`:
  \`storyId\`, \`at\`, \`day\`, \`words\`, \`ms\`, \`wpm\` (words a minute),
  \`question\` (which of the episode's questions was asked), \`right\`, \`xp\`.
- \`mode: "fast"\`: a "say it faster" round: \`reps[]\` per sentence
  (\`itemId\`, \`slug\`, \`sentence\`, \`translation\`, \`passes[]\` with each
  pass's \`ms\`, \`window\`, \`inWindow\`, \`made\` (in the window AND
  clear), and \`heard\`/\`match\`/\`pron\` (the pronunciation score, same
  shape as a spoken turn's) when the microphone was on), \`passesMade\`,
  \`sentencesMade\`, \`xp\`.
`;

const MEDIA = `# media/

YouTube videos, TikTok clips and Spotify audio prepared for the Media
library. YouTube videos play in YouTube's own player; Spotify tracks and
TikTok clips keep their downloaded audio or video here for playback and
transcription. Captions, translations and practice records are kept
alongside every kind of media.

An existing profile's \`videos/\` folder moves here automatically at
startup, for every profile, including its audio, captions, discovery data and practice history.
If both folders exist, distinct files and identical duplicates are combined;
different files at the same path are left untouched and require resolution.

Backup uploads move the same paths in R2 and folder backups: every new copy
is verified before any old file is removed. A restore from an older backup
writes directly to \`media/\` and never replaces a local file.

- \`<id>.json\` (a YouTube video id, \`sp_<Spotify track id>\` or \`tt_<TikTok video id>\`): \`title\`, \`channel\`, \`url\`,
  \`durationSec\`, \`source\` (\`captions\` = made by people,
  \`auto-captions\` = YouTube's automatic ones, \`transcription\` = the
  audio transcribed because the video had none; and how it was fetched; \`trackLang\` is the caption language, another language when the video had none in the one being learned),
  \`level\` (yours when it was prepared); \`segments[]\`: every line with
  \`start\`/\`end\` (seconds), \`sk\`, \`en\` (the translation) and
  \`tokens[]\` (every word with the dictionary's \`slug\`, \`lemma\`,
  \`gloss\`, \`cat\`, \`gender\`, and \`fresh\` when you had not met it),
  and for captions in another language \`rendered\` (the line as a Slovak
  speaker would say it, the model's rendering the known share was measured on);
  \`preTeach[]\` (the unknown words worth meeting first, with how often
  each appears); \`questions[]\` (in the language, the \`answer\` index, the
  \`kind\`); \`coverage\` (share of running words you were expected to
  know), \`wordCount\`, \`unknownCount\`, \`usage\` (the model and
  tokens the translation and questions cost).
- \`audio/<id>.mp3\`: a downloaded Spotify track, kept for playback and transcription.
- \`audio/<id>.mp4\`: a downloaded TikTok video, kept for playback.
- \`audio/<id>.jpg\`: the track's cover art.
- \`captions/<id>.<lang>.<json|xml|vtt>\`: the caption track exactly as
  YouTube served it, so the lines can be cut again without fetching.
- \`index.jsonl\`: one line per video (id, title, channel, length, level,
  date, coverage, word count, line count, pre-teach words, source, model).
- \`discover/\`: the picks on the Watch page. \`creators.json\` (the saved
  channels: \`id\`, \`name\`, \`handle\`, \`addedAt\`, \`from\`; and the
  settings, \`keepReady\`); \`scans.json\` (every video checked for a pick:
  its caption tracks, \`spoken\` = whether it is spoken in the language,
  \`skip\` = why it is not offered, \`coverage\` with the level it was measured
  at, \`sources\`); \`text/<id>.<lang>.txt\` (the caption lines of a checked
  video, so the known-word share can be measured again as you learn);
  \`youtube.json\` (what was read from your YouTube account or a Takeout
  export: the videos of your history and recommendations and your
  subscriptions, with when each was read, and \`account\`: the name, @handle
  and picture link of the account you were signed in as; no password, cookie,
  token or email);
  \`searches.json\` (the searches the cheap model wrote from your interests,
  with what they cost); \`avatars.json\` (links to channel pictures);
  \`dismissed.json\` (videos you said are not for you);
  \`dismissed-channels.json\` (suggested channels you turned down);
  \`lines/<id>.json\` (a video's caption lines with their times, so its best
  stretches can be found again without YouTube).
- \`sections/<id>.json\`: the study sections a model found for a video: each section's first and last line, its title, why it is worth studying and the words to practice (each one a word of its line), the model, the lines it saw and what the request cost. Found again only when you ask.
- \`prep/<id>.json\`: the briefing made before a video you cannot yet follow (Get ready): \`about\` (what the video is and who speaks, in English), \`parts[]\` (\`from\`, \`to\`, \`what\`: ranges of real lines with one statement each), \`keys[]\` (the words and short phrases that carry it, each copied from its line: \`at\`, \`token\`, \`span\`, \`text\`, \`why\`, and the dictionary's \`lemma\`, \`slug\`, \`gloss\` for a single word), \`summary[]\` (a short version in the language at your level, written by the model, every word glossed) with \`summaryKnown\` and \`summaryExpected\` (the shares of its words you know and the level expects), \`drafts\`, the model, the lines it saw, \`lines[]\` (Czech captions only: the Slovak rendering of the lines the briefing was built on, glossed), what it cost, and \`done\` (the last time you typed the words: when, right, total, XP). Made again only when you ask.
- \`sentences.jsonl\`: one line per model verdict on a sentence written at the end of a video: \`videoId\`, \`lemma\`, \`sentence\`, \`ok\`, \`corrected\`, \`why\`, \`model\`, \`at\`. A program's refusal is not kept.
- \`watches.jsonl\`: one line per watching: \`videoId\`, \`at\`, \`day\`,
  \`ms\` (the wall-clock time since the start), \`activeMs\` (the playing
  time the client measured, when it sent it), \`minutes\` (the minutes the
  day counted for this watching), \`mode\` (\`step\` = one line at a time, \`flow\` = straight
  through), \`segments\`, \`gotFirst\` (lines understood on the first
  unaided listen), \`gotAfter\` (after a replay, slow-down or the text),
  \`missed\`, \`replays\`, \`slowed\`, \`correct\`/\`total\` on the check,
  \`answers\`, \`tapped\` (words looked up), \`queued\` (words sent to the
  review deck), \`xp\`, and \`stats[]\` per line (\`i\`, \`words\`, \`sec\`,
  \`replays\`, \`slow\`, \`revealed\`, \`got\`) — words a second of the
  lines got first time is the listening-speed signal.
`;

const DISTRACTORS = `# Distractors

Wrong answers for the meaning questions (Lesson meaning reps and Listen),
written once by the cheap model and kept so a sentence is paid for once.

- \`near-misses.jsonl\`: one line per sentence: \`sk\`, \`en\` (its right
  translation), \`near[]\` (two English meanings that differ from it in one
  thing a form carries: person, tense, number, polarity), \`model\`,
  \`createdAt\`.
`;

const CHEATSHEETS = `# Cheatsheets

Phrase lists you made under Words → Cheatsheets, one JSON file per sheet:

- \`<id>.json\`: \`id\`, \`title\`, \`importedAt\`, \`updatedAt\` (when edited)
  and \`sections[]\`, each with \`id\`, \`title\` and \`rows[]\`. A row is
  \`text\` (the phrase in the language), \`pron\` (how to say it),
  \`meaning\` and \`note\`; the empty ones are left out.
- \`trash/\`: every version an edit or an add replaced, and removed sheets.
- \`practice/<sheet id>.json\`: Listen and type on a sheet. One entry per
  phrase you have heard, keyed by the phrase in lower case without
  punctuation: \`heard\` (times), \`caughtInARow\` (0 when the last answer
  missed) and \`at\` (when it was last heard).
- \`practice/log.jsonl\`: one line per session: \`at\`, \`day\`, \`sheet\`,
  \`title\`, \`section\` (when one section was practiced) and \`reps[]\`
  (\`text\`, \`meaning\`, \`given\` = what you typed, \`verdict\`, \`peeked\`,
  \`replays\`, \`ms\`). These answers are not in \`lessons/\`, so nothing
  that measures your listening reads them.
`;

export const DATA_READMES = {
	root: ROOT,
	audio: AUDIO,
	profile: PROFILE,
	lessons: LESSONS,
	chats: CHATS,
	stories: STORIES,
	speak: SPEAK,
	fluency: FLUENCY,
	media: MEDIA,
	distractors: DISTRACTORS,
	cheatsheets: CHEATSHEETS,
} as const;
