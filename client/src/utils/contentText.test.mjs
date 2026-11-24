// English or Thai for lessons, chapters, cosmetics and achievements, with
// Thai when English is missing (fix list item 16.10).
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  choiceText, choiceValue, contentDescription, contentName, contentTitle, dialogueText, questionText, slideContent, slideTitle, surveyText,
} from './contentText.js';

test('English mode shows English when the row has it', () => {
  assert.equal(contentTitle('en', { title: 'ตัวดำเนินการ', title_en: 'Operators' }), 'Operators');
  assert.equal(contentName('en', { name: 'ธีมอวกาศ', name_en: 'Space Theme' }), 'Space Theme');
  assert.equal(contentDescription('en-US', { description: 'ไทย', description_en: 'English' }), 'English');
});

test('Thai mode is unchanged', () => {
  assert.equal(contentTitle('th', { title: 'ตัวดำเนินการ', title_en: 'Operators' }), 'ตัวดำเนินการ');
  assert.equal(contentName(undefined, { name: 'ธีมอวกาศ', name_en: 'Space Theme' }), 'ธีมอวกาศ');
});

test('missing English falls back to Thai, never a blank', () => {
  assert.equal(contentTitle('en', { title: 'บทที่แอดมินเพิ่ม', title_en: null }), 'บทที่แอดมินเพิ่ม');
  assert.equal(contentName('en', { name: 'แมวส้ม', name_en: '  ' }), 'แมวส้ม');
  assert.equal(contentDescription('en', {}), '');
  assert.equal(contentTitle('en', null), '');
});

// Round 3: slides, quiz, placement, survey, mini-game dialogue.
test('choiceText shows English, falls back to Thai, and the Thai value stays on the row', () => {
  const choice = { choice_text: 'ก', choice_text_en: 'A' };
  assert.equal(choiceText(choice, 'en'), 'A');
  assert.equal(choiceText(choice, 'th'), 'ก');
  assert.equal(choice.choice_text, 'ก'); // what the quiz submits
  assert.equal(choiceText({ choice_text: 'ก' }, 'en'), 'ก');
  assert.equal(choiceText({ choice_text: 'ก', choice_text_en: ' ' }, 'en'), 'ก');
  assert.equal(choiceText('ก', 'en'), 'ก'); // a bare string choice
  assert.equal(choiceText(null, 'en'), '');
  assert.equal(choiceText('ก', 'en', 'A'), 'A'); // bare string with an aligned English entry
  assert.equal(choiceText('ก', 'th', 'A'), 'ก');
  assert.equal(choiceValue('ก'), 'ก');
  assert.equal(choiceValue({ choice_text: 'ก', choice_text_en: 'A' }), 'ก'); // never the English
});

test('slideContent and slideTitle behave the same way, with the title alias', () => {
  assert.equal(slideContent({ slide_content: 'ไทย', slide_content_en: 'English' }, 'en'), 'English');
  assert.equal(slideContent({ slide_content: 'ไทย' }, 'en'), 'ไทย');
  assert.equal(slideContent({ slide_content: 'ไทย', slide_content_en: 'English' }, 'th'), 'ไทย');
  assert.equal(slideTitle({ slide_title: 'ไทย', slide_title_en: 'English' }, 'en'), 'English');
  assert.equal(slideTitle({ title: 'ไทย', title_en: 'English' }, 'en'), 'English');
  assert.equal(slideTitle({ title: 'ไทย' }, 'en-GB'), 'ไทย');
  assert.equal(slideTitle({}, 'en'), '');
});

test('questionText, surveyText and dialogueText fall back to Thai', () => {
  assert.equal(questionText({ question_text: 'ไทย', question_text_en: 'Q' }, 'en'), 'Q');
  assert.equal(questionText({ prompt: 'ไทย', prompt_en: 'Q' }, 'en'), 'Q');
  assert.equal(questionText({ question_text: 'ไทย' }, 'en'), 'ไทย');
  const question = { title: 'ไทย', title_en: 'Title', text: 'คำอธิบาย', description_en: 'About' };
  assert.equal(surveyText(question, 'en', 'title'), 'Title');
  assert.equal(surveyText(question, 'en', 'description'), 'About');
  assert.equal(surveyText(question, 'th', 'description'), 'คำอธิบาย');
  const option = { label: 'มือใหม่', option_text_en: 'Beginner', description: 'ไทย' };
  assert.equal(surveyText(option, 'en', 'option_text'), 'Beginner');
  assert.equal(surveyText(option, 'en', 'option_description'), 'ไทย');
  assert.equal(dialogueText({ dialogue_text: 'สวัสดี', dialogue_text_en: 'Hello' }, 'en'), 'Hello');
  assert.equal(dialogueText({ dialogue_text: 'สวัสดี' }, 'en'), 'สวัสดี');
});

test('a mini-game branch choice row shows English but is submitted and logged in Thai', () => {
  const row = { choice_id: 7, dialogue_id: 3, choice_text: 'ไปต่อ', choice_text_en: 'Continue', next_dialogue_id: 9, choice_order: 1 };
  assert.equal(choiceText(row, 'en'), 'Continue');
  assert.equal(choiceText(row, 'th'), 'ไปต่อ');
  assert.equal(choiceValue(row), 'ไปต่อ');
  assert.equal(choiceText({ ...row, choice_text_en: null }, 'en'), 'ไปต่อ');
});
