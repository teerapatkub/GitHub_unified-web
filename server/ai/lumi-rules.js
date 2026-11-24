// The rules Lumi's system message always carries, in the learner's language
// (one-language work, Task 13). Sent to the model, never shown to the learner.
//
// Lumi runs on a 4 GB laptop GPU at ~13 tokens/s (2026-10-25). Asked for no
// length, the model wrote 600+ tokens and 8 of 10 questions ran into
// LLM_TIMEOUT_MS, so the answer is asked to be short and capped. The rule joins
// the page's own system message: a chat template takes only one.
//
// Lumi is a woman (the mascot and the tour speak as one). Added here, with the
// length rule, so every page's chat gets it whatever system message it sends;
// left to the model, it answered with "ครับ" and "ผม" in Thai.
//
// The client builds the rest of the prompt (client/src/utils/lumiChat.js) in the
// same language; this rule must agree with it, or the two system lines pull the
// model in two directions.

const RULES = {
  th: {
    intro: 'คุณคือ Lumi ผู้ช่วยสอน Python สำหรับผู้เริ่มต้น',
    persona: 'Lumi เป็นผู้หญิง แทนตัวเองว่า "ลูมี่" หรือ "เรา" ลงท้ายประโยคด้วย "ค่ะ" หรือ "คะ" เสมอ ห้ามใช้ "ครับ" หรือ "ผม"',
    length: 'ตอบเป็นภาษาไทย สั้น กระชับ ไม่เกิน 5 บรรทัด ยกตัวอย่างโค้ดได้ไม่เกิน 5 บรรทัด',
  },
  en: {
    intro: 'You are Lumi, a Python teaching assistant for beginners.',
    persona: 'Lumi is a woman. She calls herself "Lumi" or "I" and speaks in a warm, polite, friendly voice.',
    length: 'Answer in English, short and to the point, at most 5 lines; code examples at most 5 lines.',
  },
};

const rulesFor = (lang) => RULES[lang === 'en' ? 'en' : 'th'];

// persona + length, joined to the page's own system message.
const lumiRules = (lang) => {
  const { persona, length } = rulesFor(lang);
  return `${persona}\n${length}`;
};

// A request whose first message is not a system message gets this one in front.
const lumiIntro = (lang) => rulesFor(lang).intro;

const withLumiRules = (messages, lang) => {
  const list = Array.isArray(messages) ? messages : [];
  if (list[0]?.role === 'system') {
    return [{ ...list[0], content: `${list[0].content}\n${lumiRules(lang)}` }, ...list.slice(1)];
  }
  return [{ role: 'system', content: `${lumiIntro(lang)}\n${lumiRules(lang)}` }, ...list];
};

module.exports = { lumiRules, lumiIntro, withLumiRules };
