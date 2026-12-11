import { forwardRef } from 'react';
import { TerminalSquare } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import i18n from '../../i18n.js';

// The output area under the editor: what the code printed, the checker's
// verdict lines, and the input() prompt while the code waits for the learner.
//
// toneOf(line) returns a class for one line; the default reads the ✓ / ✗ marks
// the checkers print and "Error" lines. The checkers write their lines with
// t('terminal.*'), so the words to look for are the ones in the current language.
const startsWithAny = (text, words) => words.some((word) => word && text.startsWith(word));
const defaultTone = (line) => {
  const text = String(line);
  const word = (key) => i18n.t(`terminal.${key}`);
  if (text.startsWith('✓') || startsWithAny(text, [word('passed')])) return 'font-bold text-emerald-400';
  if (text.startsWith('✗') || text.startsWith('Error') || text.startsWith('System Error')) return 'font-bold text-red-400';
  if (startsWithAny(text, [word('expected'), word('got'), 'Expected', 'Got'])) return 'text-amber-300';
  if (text.startsWith('---') || startsWithAny(text, [word('checking')])) return 'text-sky-300';
  return 'text-slate-200';
};

const OutputPanel = forwardRef(function OutputPanel(
  { title, lines, emptyText, toneOf = defaultTone, children },
  ref,
) {
  const { t } = useTranslation();
  return (
    <>
      <div className="flex shrink-0 items-center gap-2 border-b border-slate-800 px-3 py-1.5 text-xs font-bold text-slate-400">
        <TerminalSquare className="h-3.5 w-3.5" aria-hidden="true" />
        {title ?? t('workbench.output')}
      </div>
      <div ref={ref} className="min-h-0 flex-1 overflow-y-auto px-3 py-2 font-mono text-[13px] leading-6">
        {lines.length === 0 ? <p className="font-sans text-slate-400">{emptyText}</p> : null}
        {lines.map((line, index) => (
          <div key={`${index}-${line}`} className={`whitespace-pre-wrap ${toneOf(line)}`}>{line}</div>
        ))}
        {children}
      </div>
    </>
  );
});

export default OutputPanel;

// The prompt shown while input() waits; Enter sends the line.
//
// A bare input() has no prompt text, and the box used to be a borderless,
// transparent field under an empty terminal: learners read the page as stuck
// ("กำลังเตรียม Python" forever, 2026-11-30). The box now has a border and a
// placeholder, with a line above it saying the program is waiting.
export function InputPrompt({ prompt, value, onChange, onEnter, showWaitingMessage = true }) {
  const { t } = useTranslation();
  return (
    <div className="mt-1">
      {showWaitingMessage && <p className="font-sans text-xs font-bold text-amber-300">{t('workbench.waitingInput')}</p>}
      <label className="mt-1 flex items-center gap-1 rounded-md border border-emerald-500/60 bg-slate-900/60 px-2 py-1 text-emerald-300">
        <span className="whitespace-pre">{prompt || '>'}</span>
        <input
          autoFocus
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => { if (event.key === 'Enter') onEnter(); }}
          placeholder={t('workbench.inputPlaceholder')}
          className="ml-1 min-w-0 flex-1 bg-transparent text-white outline-none placeholder:text-slate-500"
          aria-label={t('workbench.programInput')}
        />
      </label>
    </div>
  );
}
