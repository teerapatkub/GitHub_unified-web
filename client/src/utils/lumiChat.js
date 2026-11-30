// The one way a page talks to Lumi (POST /api/ai/chat).
//
// Three pages had their own copy of this and two of them sent `message` while
// the server reads `messages`, so the model only ever saw the system prompt and
// answered every question with a self-introduction (2026-11-12). Building the
// request here keeps every page on the same shape.
import { API_BASE } from '../config/api.js';
import i18n from '../i18n.js';
import { buildLumiPrompt } from './lumiPrompt.js';

/**
 * The messages for one question. The prompt is written in the language the UI
 * is in right now (read when the message is built, so a switch applies to the
 * very next question); the wording itself is in lumiPrompt.js.
 *
 * @param {object} context see buildLumiPrompt; `lang` defaults to the UI language
 */
export function buildLumiMessages(context) {
  return buildLumiPrompt({ lang: i18n.resolvedLanguage, ...context });
}

// Splits a text/event-stream body into the JSON payloads of its `data:` lines.
function* parseEvents(buffer) {
  for (const block of buffer.split('\n\n')) {
    const data = block
      .split('\n')
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trimStart())
      .join('\n');
    if (!data) continue;
    try {
      yield JSON.parse(data);
    } catch {
      // A malformed event is skipped rather than ending the answer.
    }
  }
}

export class LumiError extends Error {
  constructor(message, partial = '') {
    super(message);
    this.name = 'LumiError';
    this.partial = partial;
  }
}

/**
 * Asks Lumi and reports the answer as it is written.
 *
 * `onText` receives the whole answer so far each time more arrives, so a page
 * can simply set its chat bubble to it. Resolves with the full answer.
 * Rejects with a LumiError (its `partial` holds whatever arrived) or, when the
 * learner pressed stop, with the AbortError from `signal`.
 */
// `context` rides along with the messages; { taskId } lets the server answer a
// "write the code for me" on a Debug Lab or Challenge task itself.
export async function streamLumi({ messages, context = {}, onText = () => {}, signal, fetchImpl = fetch }) {
  const response = await fetchImpl(`${API_BASE.replace(/\/+$/, '')}/api/ai/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
    body: JSON.stringify({ ...context, messages }),
    signal,
  });

  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new LumiError(body?.reply || body?.error || `HTTP ${response.status}`);
  }

  const type = response.headers.get('content-type') || '';
  if (!type.includes('text/event-stream') || !response.body) {
    // An older server answers with one JSON reply.
    const body = await response.json().catch(() => null);
    const reply = String(body?.reply || '');
    onText(reply);
    return reply;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let pending = '';
  let answer = '';
  for (;;) {
    const { value, done } = await reader.read();
    pending += decoder.decode(value || new Uint8Array(), { stream: !done });
    const cut = done ? pending.length : pending.lastIndexOf('\n\n') + 2;
    if (cut > 1) {
      for (const event of parseEvents(pending.slice(0, cut))) {
        if (typeof event.text === 'string') {
          answer += event.text;
          onText(answer);
        } else if (event.error) {
          throw new LumiError(String(event.error), answer);
        }
      }
      pending = pending.slice(cut);
    }
    if (done) break;
  }
  if (!answer.trim()) throw new LumiError('empty reply');
  return answer;
}
