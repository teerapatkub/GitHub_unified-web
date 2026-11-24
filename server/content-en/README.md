# English content files

English text for lessons, quizzes, the placement test, the signup survey and
the mini-game. `migrate-content-en.js` (`migrateContentEn(db, dir)`) adds the
`_en` columns and fills them from the files in this folder.

Read this before writing or editing a file. The matching keys must be exact: a
key that matches no row is silently skipped (nothing is written, nothing fails),
so a typo shows up as English that never appears.

## Rules for every file

- **Display text only.** The server grades on the Thai text and never reads
  English. Never change what a quiz or placement answer means by translating it.
- **Never translate code.** Leave `starter` code, expected output, and string
  literals exactly as they are. A `print("สวัสดี")` example stays `print("สวัสดี")`,
  and an `Output:` block shows the real output (Thai output stays Thai). Only the
  explanatory prose around code is translated.
- **Matching is by stable keys, never by serial ids.** Ids differ between
  databases. The keys are listed per file below.
- **Fills only empty cells.** A cell that already has English (an administrator
  wrote it, or an earlier run filled it) is left alone. To replace English that is
  already in a database, write a new migration that clears it first.
- **A missing file is skipped.** An entry or field you leave out stays Thai.
- Files are UTF-8 JSON. A blank string is treated as "not provided".

## `lesson-<chapter>-<lesson>.json`

One file per lesson, named by the lesson's position: `lesson-1-1.json` is chapter
1, lesson 1. (The number is only a file name; the match uses
`lesson_title_th`.)

```json
{
  "lesson_title_th": "<exact Thai lesson title, lessons.title>",
  "content": "<lessons.content_en>",
  "slides": [
    { "order": 1, "title": "<slide title>", "content": "<slide body>" }
  ],
  "questions": [
    {
      "order": 1,
      "quiz_type": "pre",
      "text": "<question text>",
      "choices": { "<exact Thai choice_text>": "<English>" }
    }
  ],
  "dialogues": [
    {
      "story": true,
      "exercise_order": "START",
      "order": 0,
      "branch_key": "default",
      "phase": "pre_submit",
      "text": "<what the NPC says>",
      "choices": [{ "order": 1, "text": "<English for the button>" }]
    }
  ]
}
```

| Part | Matched by |
|---|---|
| lesson | `lesson_title_th` equals `lessons.title` exactly |
| slide | that lesson + `lesson_slides.slide_order` = `order` |
| question | that lesson + `lesson_quizzes.quiz_type` (`pre` or `post`) + `quiz_questions.question_order` = `order` |
| choice | that question + the exact Thai `choice_text` (the key of `choices`) |
| dialogue choice (button) | that dialogue (same key) + `mini_game_choices.choice_order` = `order` |
| dialogue | that lesson + story or exercise (`story: true` = `exercise_id IS NULL`; without it = `exercise_id IS NOT NULL`) + `exercise_order` + `order` (`dialogue_order`) + `branch_key` + `phase` (`dialogue_phase`) |

`story` says which kind of line it is. A **story line** (Lumi and the other NPCs
narrating the lesson, no exercise behind it, `exercise_id IS NULL`) needs
`"story": true`. An **exercise line** (the task text of a mini-game exercise,
`exercise_id IS NOT NULL`) must leave it out. The two kinds can share the same
`exercise_order`, `order`, branch and phase with different Thai text (lesson 2
does), so the flag is part of the key. Branch buttons (`choices`) hang off a
dialogue and follow the same flag. The serial id is never used.

`exercise_order` is the dialogue's own `mini_game_dialogues.exercise_order`
(`"START"`, `"1A"`, `"2"`, `"end"`, ...). It is needed because `dialogue_order`
starts again at 0 in every exercise of a lesson; without it one entry would match
the line of several exercises. `branch_key` defaults to `"default"` and `phase`
to `"pre_submit"` when left out.

Quiz choices: only choices written for **display** are translated. The Thai
`choice_text` key must be the exact stored text (including spaces and
punctuation), because it is also what the learner's answer is compared with.

### Slide text: how the client reads it

Code slides mix explanation and code in one text. The client splits them by
line, so the English must follow these rules or code and prose get mixed up.

- A line that is exactly **`Example code:`** introduces a code block.
- A line that is exactly **`Output:`** or **`Output shown:`** introduces the
  output block. (Anything up to 30 characters without a colon may sit before the
  colon, for example `Output shown:`.)
- Each label is **on its own line**.
- An English prose line is a line that starts with a capital letter, has no
  operator or bracket characters, and is either 3 or more words or ends in `:`.
- **An English prose line must not contain an identifier directly followed by
  `(` or a double quote** (`len(`, `print("`, `Student("A"`). The client treats
  such a line as code. Refer to a function by name in backticks without
  parentheses, `` `len` `` rather than `len()`. Backticks, `-` list markers and
  backslashes also make a line read as code; for an intro that needs them, put the
  code in a fenced block (see "Starting a file" below). The intro is split like
  everything else unless the slide has a fenced block.

## `placement.json`

The signup placement test (`advanced_validation`).

```json
{
  "questions": [
    {
      "question_text_th": "<exact Thai question_text>",
      "text": "<English question>",
      "choices": { "<exact Thai choice_text>": "<English>" }
    }
  ]
}
```

Matched by the exact Thai question text, then the exact Thai choice text inside
that question. The answer a player submits, and the one graded, stays the Thai
`choice_text` (and `correct_answer` is never touched). Code-only choices
(`"3"`, `"{}"`) may be left out or repeated unchanged.

## `survey.json`

The signup survey.

```json
{
  "questions": [
    {
      "question_key": "goal",
      "title": "<English title>",
      "description": "<English description>",
      "options": [
        { "option_key": "web", "option_text": "<English>", "option_description": "<English>" }
      ]
    }
  ]
}
```

Matched by `survey_questions.question_key`, and options by `option_key` inside
that question. Only the active questions have keys.

## `mini-game-world.json`

```json
{
  "locations": [{ "location_key": "python_lab", "name": "<English>", "description": "<English>" }],
  "npcs": [{ "npc_key": "lumi", "name": "<English>", "description": "<English>" }]
}
```

Matched by `location_key` / `npc_key`. The mini-game sends them on each dialogue
line as `location_name_en`, `location_description_en`, `npc_name_en`,
`npc_description_en`.

## Starting a file: `npm run dump:content-en`

Instead of copying keys by hand, write a skeleton with every key already in it
and only the English left to fill:

```
npm run dump:content-en -- --only "lesson-2-*"      # one chapter (file-name glob)
npm run dump:content-en -- --only 9,10              # lessons by lesson_id
npm run dump:content-en -- --world                  # placement, survey, mini-game world
npm run dump:content-en -- --out <folder>           # where to write
npm run dump:content-en -- --db <url>               # reuse a seeded database (fast)
```

It reads the seeded rows the same way the check does (same boot, same `--db` /
`TEST_DATABASE_URL`). Files go to a scratch folder (`<temp>/content-en-dump`)
unless you give `--out`; they are never written into this folder by themselves,
so you copy over only what you finished.

Every entry has the English fields empty (`""`) and the Thai next to them in a
`"th"` object (the slide type, a question's type and correct answer, the Thai
text). Fill the empty strings and leave `th` alone. **Neither the loader nor the
check reads `th`**, so it can stay in the file, but delete it from the final
file to keep it small. Only what needs English is listed: a choice such as `"3"`
or a button with no Thai is left out.

Code slides: the dump shows the Thai slide in `th.content`. Copy its code lines
exactly. A line of English prose that has a backtick, a `-` list marker, a
backslash or an operator is read as code by the splitter (`codeSlide.js`), which
would move the intro into the code. The way around it is to put a fenced block
around the code (a line with three backticks and `python`, the code, a line with
three backticks). The slide is then read as one intro, one code block and the
output, and the intro is not split any more, so backticks and lists are fine
there. In that form leave out the `Example code:` line.

## Checking your files: `npm run test:content-en`

Run this from `server/` before handing a file in. It compares your files with the
seeded Thai rows and fails (exit code 1) if anything is wrong. It needs
`TEST_DATABASE_URL` (a disposable PostgreSQL server) because it boots the server
once to get the seed, which takes a minute.

```
npm run test:content-en                         # every file
npm run test:content-en -- --only "lesson-3-*"  # one chapter (file-name glob)
npm run test:content-en -- --only 9,10          # lessons by lesson_id
npm run test:content-en -- --all                # list every problem, not the first 3 per file
npm run test:content-en -- --db <url>           # reuse a database that already has the seed (fast)
npm run test:content-en -- --dir <folder>       # check another folder
```

The output has one line per file, the problems under it, and `N problems` at the
end. Every problem line starts with a tag that names the check.

| Tag | What it means | How to fix it |
|---|---|---|
| `coverage` | A Thai row has no English: a lesson, slide title or body, question, choice, dialogue line, button, placement or survey text, location or NPC. A `[no file]` file does not exist yet. | Add the entry. A row with no Thai in it (a choice such as `"3"`) needs nothing. |
| `code-slide` | In a code slide, the code, once every `#` comment is removed (whole-line comments and trailing comments after code, outside any string literal), is not identical to the Thai. | Copy the code from the Thai slide byte for byte. Translate whole-line and trailing `#` comments; never change anything else in a code line. Keep each comment's position and its `#`. A `#` inside a string (`print("#1")`) is code, not a comment, and Thai string literals stay Thai. |
| `fill-answer` | A fill question's answer is Thai text, and the English question does not contain it. | Keep the string in the English question exactly, so the learner knows what to type. |
| `stray-thai` | Thai in English text. Thai is allowed only in code lines, the Output block, fenced code and backticks, the fill answer above, and a quoted string that appears exactly the same in the Thai source (program output kept as it is). A Thai sentence in quotes that is not in the source is still stray. | Translate it, or put the code in backticks. Thai in a `#` comment of a code slide must be translated. |
| `choice-key` | A key in `choices` is not the Thai `choice_text` of that question. | Copy the key from the database text exactly (spaces and punctuation included). The loader would skip it silently. |
| `structure` | The client's splitter (`client/src/utils/codeSlide.js`) reads the English slide differently from the Thai: a different intro/code/output layout, or an English sentence read as code. | Follow "Slide text" above: labels on their own line, no `name(` or double quote in an English prose line, and the Output block unchanged. |
| `unknown-key` | An entry matches no row (typo in a title, order, `quiz_type`, `branch_key`, key, option), appears twice, or a file name the loader never reads. Also: several different seeded rows share one key. | Fix the key. If the message says rows share a key, tell the maintainer: it cannot be translated until the loader can tell the rows apart. |

## Not covered by files

- The promotion exam is a question bank in `promotionExamRoutes.js` (not a
  database table); its English (`prompt_en`, `choices_en`) is written there.

## Adding or fixing translations later

The migration runs once per database. To add English after it has been applied,
edit the files here and register a new migration that calls `migrateContentEn`
again; cells already filled are skipped, so repeating it is safe. Never edit an
applied migration.
