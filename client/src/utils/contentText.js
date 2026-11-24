import { pickLocalized } from './problemText.js';

/**
 * English or Thai for lessons, chapters, cosmetics and achievements (fix list
 * item 16.10). Those rows keep Thai in the plain column (`title`, `name`,
 * `description`) and English beside it (`title_en`, `name_en`,
 * `description_en`, server/migrate-english-names.js). Same rule as problems:
 * ask for a language, get the other one rather than a blank when it is missing.
 *
 * `lang` is i18next's language; anything but 'en' is Thai.
 */
const asLang = (lang) => (String(lang || '').startsWith('en') ? 'en' : 'th');

export const contentTitle = (lang, row) => pickLocalized(asLang(lang), row?.title_en, row?.title);

export const contentName = (lang, row) => pickLocalized(asLang(lang), row?.name_en, row?.name);

export const contentDescription = (lang, row) =>
    pickLocalized(asLang(lang), row?.description_en, row?.description);

/**
 * Round 3: lesson slides, quiz and placement questions, the sign-up survey and
 * mini-game dialogue. These take the row first and the language second, and
 * show the language asked for, or the other one rather than a blank.
 *
 * They only change what is DISPLAYED. Grading never sees English: a quiz or
 * placement answer is submitted as the Thai `choice_text` the server compares
 * against, a survey answer as its key or id.
 */
const pick = (row, lang, enKeys, thKeys) => {
    const first = (keys) => keys.map((key) => row?.[key]).find((value) => value != null && String(value).trim() !== '');
    return pickLocalized(asLang(lang), first(enKeys), first(thKeys));
};

// The slides API aliases `slide_title` to `title`, so accept both.
export const slideTitle = (slide, lang) =>
    pick(slide, lang, ['slide_title_en', 'title_en'], ['slide_title', 'title']);

export const slideContent = (slide, lang) =>
    pick(slide, lang, ['slide_content_en', 'content_en'], ['slide_content', 'content']);

export const questionText = (question, lang) =>
    pick(question, lang, ['question_text_en', 'prompt_en'], ['question_text', 'prompt']);

// A choice is an object, or a bare string (placement, promotion exam). A bare
// string has no English of its own; `english` is its aligned `choices_en` entry.
export const choiceText = (choice, lang, english) =>
    typeof choice === 'string'
        ? pickLocalized(asLang(lang), english, choice)
        : pick(choice, lang, ['choice_text_en', 'text_en'], ['choice_text', 'text']);

/** The Thai text a quiz submits for a choice, whatever shape the choice has. */
export const choiceValue = (choice) =>
    typeof choice === 'string' ? choice : (choice?.choice_text ?? choice?.text ?? '');

// The survey API aliases columns (`option_text AS label`, `description AS text`),
// so each field accepts the raw column name and the alias it is served under.
const SURVEY_FIELDS = {
    title: [['title_en'], ['title']],
    description: [['description_en', 'text_en'], ['description', 'text']],
    option_text: [['option_text_en', 'label_en'], ['option_text', 'label']],
    option_description: [['option_description_en', 'description_en'], ['option_description', 'description']],
};

/** `field`: 'title', 'description', 'option_text' or 'option_description'. */
export const surveyText = (row, lang, field) => {
    const [enKeys, thKeys] = SURVEY_FIELDS[field] || [[`${field}_en`], [field]];
    return pick(row, lang, enKeys, thKeys);
};

export const dialogueText = (line, lang) =>
    pick(line, lang, ['dialogue_text_en'], ['dialogue_text']);
