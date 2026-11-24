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
| dialogue | that lesson + `exercise_order` + `order` (`dialogue_order`) + `branch_key` + `phase` (`dialogue_phase`) |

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
  parentheses, `` `len` `` rather than `len()`, or put the sentence in the intro
  prose (the part before the first `Example code:`), which is not split.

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

## Not covered by files

- The promotion exam is a question bank in `promotionExamRoutes.js` (not a
  database table); its English (`prompt_en`, `choices_en`) is written there.

## Adding or fixing translations later

The migration runs once per database. To add English after it has been applied,
edit the files here and register a new migration that calls `migrateContentEn`
again; cells already filled are skipped, so repeating it is safe. Never edit an
applied migration.
