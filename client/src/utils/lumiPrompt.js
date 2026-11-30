// The words of the prompt a page sends Lumi, in the learner's language.
//
// Written for the model, never shown to the learner - and it matters which
// language they are in: a Thai system message makes the model answer in Thai
// even to an English question. The server joins its own rules to this message
// (server/ai/lumi-rules.js: length and persona, one version per language);
// the two must agree, or the model gets one instruction in each language.
//
// Pure on purpose (no imports): lumiChat.js picks the language at the moment
// the message is built, and tests can call this directly.

const HISTORY_TURNS = 6;
// A learner's file is small, but a pasted block of output can be huge; the
// model reads every character before it writes the first one (CPU-only host).
const MAX_CODE_CHARS = 4000;

const WORDS = {
  th: {
    intro: 'คุณคือ Lumi ผู้ช่วยสอน Python ของผู้เรียนที่เพิ่งเริ่มต้น ตอบเป็นภาษาไทย สั้น ตรงประเด็น', // i18n-ignore: sent to the model, not shown
    noFullSolution: 'ตอบเรื่องโจทย์ข้อนี้โดยตรง ถ้าผู้เรียนขอให้เขียนโค้ดให้ อย่าเฉลยทั้งข้อ แต่ให้ชี้บรรทัดในโค้ดของผู้เรียนที่ทำให้ผลลัพธ์ผิด บอกเหตุผลสั้นๆ และบอกแนวทางแก้', // i18n-ignore: sent to the model, not shown
    problem: (text) => `โจทย์: ${text}`, // i18n-ignore: sent to the model, not shown
    description: (text) => `คำอธิบายโจทย์:\n${text}`, // i18n-ignore: sent to the model, not shown
    expected: (text) => `ผลลัพธ์ที่โจทย์ต้องการ:\n${text}`, // i18n-ignore: sent to the model, not shown
    level: (text) => `ระดับของผู้เรียน: ${text}`, // i18n-ignore: sent to the model, not shown
    code: (text) => `โค้ดล่าสุดของผู้เรียน:\n${text}`, // i18n-ignore: sent to the model, not shown
  },
  en: {
    intro: "You are Lumi, a Python teaching assistant for a learner who has just started. Answer in English, short and to the point.",
    noFullSolution: "Answer about this problem directly. If the learner asks you to write the code for them, don't give the whole solution; point to the line in their code that makes the output wrong, say briefly why, and explain how to fix it.",
    problem: (text) => `Problem: ${text}`,
    description: (text) => `Problem description:\n${text}`,
    expected: (text) => `The output the problem wants:\n${text}`,
    level: (text) => `Learner's level: ${text}`,
    code: (text) => `The learner's latest code:\n${text}`,
  },
};

const asText = (value) => (Array.isArray(value) ? value.join('\n') : String(value ?? '')).trim();

// 'en', 'en-US' -> 'en'; anything else is Thai, as the server reads the header.
export const lumiLanguage = (language) => (String(language || '').startsWith('en') ? 'en' : 'th');

/**
 * @param {object} context
 * @param {string} [context.lang]         'th' | 'en' (or a locale such as 'en-US')
 * @param {string} [context.title]        the problem's title
 * @param {string|string[]} [context.description] the problem's instructions
 * @param {string} [context.expected]     the output the problem wants (its example), so the model can compare
 * @param {string|number} [context.level] the learner's level
 * @param {string} [context.code]         the code in the editor now
 * @param {{role: string, text: string}[]} [context.history] the chat so far, `ai`/`user` roles
 * @param {string} context.userText       the question being asked now
 */
export function buildLumiPrompt({ lang, title, description, expected, level, code, history = [], userText }) {
  const words = WORDS[lumiLanguage(lang)];
  const lines = [words.intro, words.noFullSolution];
  if (asText(title)) lines.push(words.problem(asText(title)));
  if (asText(description)) lines.push(words.description(asText(description)));
  if (asText(expected)) lines.push(words.expected(asText(expected)));
  if (asText(level)) lines.push(words.level(asText(level)));
  const source = String(code ?? '');
  if (source.trim()) lines.push(words.code(source.slice(0, MAX_CODE_CHARS)));

  const earlier = history
    .filter((m) => (m?.role === 'user' || m?.role === 'ai') && asText(m.text) && !m.pending)
    .slice(-HISTORY_TURNS)
    .map((m) => ({ role: m.role === 'ai' ? 'assistant' : 'user', content: asText(m.text) }));

  return [
    { role: 'system', content: lines.join('\n') },
    ...earlier,
    { role: 'user', content: String(userText ?? '') },
  ];
}
