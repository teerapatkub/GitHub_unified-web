import React, { useEffect, useRef, useState } from 'react';
import usePyodide from '../../hooks/usePyodide';
import friendlyPyError from '../../utils/friendlyPyError';
import Editor from '@monaco-editor/react';
import { EDITOR_FONT_FAMILY } from '../../utils/editorFont.js';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCircle2,
  Coins,
  Copy,
  ListChecks,
  Loader2,
  MessageSquareCode,
  Play,
  RefreshCcw,
  RotateCcw,
  Send,
  Square,
} from 'lucide-react';
import CodeWorkbench, { BriefHeading, FileTab, ToolButton } from '../workbench/CodeWorkbench';
import { ACCENTS } from '../workbench/accents.js';
import WorkbenchMenu from '../workbench/WorkbenchMenu';
import WorkbenchFooter from '../workbench/WorkbenchFooter';
import LumiPanel from '../workbench/LumiPanel';
import OutputPanel, { InputPrompt } from '../workbench/OutputPanel';
import { API_BASE } from '../../config/api.js';
import useLumiChat from '../../hooks/useLumiChat';
import { buildLumiMessages } from '../../utils/lumiChat';
import { useTranslation } from 'react-i18next';
import InlineCodeText from '../ui/InlineCodeText.jsx';

export default function CodingWorkspace({
  taskId,
  resetKey,
  sectionLabel,
  title,
  accent = 'blue',
  instructions,
  example,
  initialCode,
  starterMessage,
  testCases,
  submitLabel,
  quickActions = [],
  rewardXp = 0,
  rewardCoins = 0,
  rerollsRemaining = 0,
  onReroll,
  rerolling = false,
  onSubmitTask,
  onCheckTask,
  onTaskSubmitted,
  workspaceNotice = '',
}) {
  const { t, i18n } = useTranslation();
  const [code, setCode] = useState(initialCode);
  const [terminalLines, setTerminalLines] = useState([]);
  // Python runs in the shared Web Worker (usePyodide) so an infinite loop in a
  // learner's code is interrupted instead of freezing the tab.
  const { status: pyStatus, runCode, stopRun } = usePyodide();
  // 'running' is not loading: a program waiting on input() is running. Only
  // 'loading' means Python is still being prepared.
  const isLoading = pyStatus !== 'ready';
  const pythonLoading = pyStatus === 'loading';
  const [isRunning, setIsRunning] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  const [hasPassedTests, setHasPassedTests] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [currentInput, setCurrentInput] = useState('');
  const [currentPrompt, setCurrentPrompt] = useState('');
  const [isAiOpen, setIsAiOpen] = useState(false);
  const [chatHistory, setChatHistory] = useState([{ role: 'ai', text: starterMessage }]);
  const [chatInput, setChatInput] = useState('');
  const lumi = useLumiChat();
  const isAiResponding = lumi.isResponding;
  const stopLumi = lumi.stop;

  const inputResolverRef = useRef(null);
  // The ref holds the pending input() resolver; the state re-renders the page so the
  // input box appears even when the prompt is empty (bug H1: a bare input() froze the page).
  const [isWaitingInput, setIsWaitingInput] = useState(false);
  const setInputResolver = (resolve) => {
    inputResolverRef.current = resolve;
    setIsWaitingInput(Boolean(resolve));
  };
  const terminalRef = useRef(null);
  const chatEndRef = useRef(null);

  const tone = ACCENTS[accent === 'rose' ? 'rose' : 'blue'];

  const appendLine = (text) => setTerminalLines((prev) => [...prev, text]);

  useEffect(() => {
    if (terminalRef.current) {
      terminalRef.current.scrollTop = terminalRef.current.scrollHeight;
    }
  }, [terminalLines]);

  useEffect(() => {
    if (chatEndRef.current) {
      chatEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [chatHistory]);

  // A new task starts clean. The greeting is read through a ref so that
  // switching language does not wipe the learner's code.
  const starterRef = useRef(starterMessage);
  starterRef.current = starterMessage;
  // `resetKey` names the problem being worked on: the other-language twin of a
  // task has a different taskId but the same key, so a switch keeps the work.
  // Without one, any change of task or starter code resets, as it always did.
  const resetToken = resetKey ?? `${taskId}\u0000${initialCode}`;
  const initialCodeRef = useRef(initialCode);
  initialCodeRef.current = initialCode;
  useEffect(() => {
    setCode(initialCodeRef.current);
    setTerminalLines([]);
    setIsSuccess(false);
    setHasPassedTests(false);
    setChatHistory([{ role: 'ai', text: starterRef.current }]);
    stopLumi();
  }, [resetToken, stopLumi]);

  // While the chat is still only the greeting, it follows a language switch.
  useEffect(() => {
    setChatHistory((prev) => (prev.length === 1 && prev[0].role === 'ai' ? [{ role: 'ai', text: starterMessage }] : prev));
  }, [starterMessage]);

  // Interactive input() for the worker: show the prompt and resolve when the
  // learner presses Enter (see handleInputKeyDown).
  const requestInputFromLearner = (promptText = '') => {
    setCurrentPrompt(promptText);
    return new Promise((resolve) => {
      setInputResolver(resolve);
    });
  };

  const normalizeText = (text) => {
    if (!text) return '';
    return text
      .trim()
      .replace(/\r/g, '')
      .replace(/(\d+\.\d{5,})/g, (match) => parseFloat(parseFloat(match).toFixed(2)).toString())
      .replace(/\s+/g, ' ');
  };

  const handleRun = async () => {
    if (pyStatus !== 'ready' || isRunning) return;
    setTerminalLines([]);
    setIsRunning(true);
    setIsSuccess(false);
    setHasPassedTests(false);

    const result = await runCode(code, [], {
      interactive: true,
      mainFileName: 'main.py',
      onInput: requestInputFromLearner,
      onStdout: (text) => { if (text.trim()) appendLine(text); },
      onStderr: (text) => appendLine(`Error: ${text}`),
    });

    if (!result.success && !result.interrupted && result.error && result.error !== 'Timeout') {
      const explained = friendlyPyError(result.error, i18n.resolvedLanguage);
      if (explained.message) appendLine(explained.message);
    }
    setIsRunning(false);
  };

  const handleRunTests = async () => {
    // "ตรวจคำตอบ" while a run waits on input(): stop that run first, so the
    // check is never blocked behind a prompt the learner has not answered.
    if (isWaitingInput) {
      stopRun();
      setInputResolver(null);
      setCurrentPrompt('');
      setCurrentInput('');
      await new Promise((resolve) => setTimeout(resolve, 0));
    } else if (pyStatus !== 'ready' || isRunning) return;
    setIsRunning(true);
    setTerminalLines([t('codingWorkspace.grading')]);
    let allPassed = true;
    setIsSuccess(false);
    setHasPassedTests(false);

    for (let index = 0; index < testCases.length; index += 1) {
      const test = testCases[index];
      const encodedCode = btoa(unescape(encodeURIComponent(code)));
      // Feed the case's input via StringIO, capture what the code prints, then
      // print it back so it reaches the worker's stdout. Runs in the worker, so a
      // learner whose code loops forever is interrupted, not left freezing the tab.
      const gradingScript = [
        'import sys, builtins, base64',
        'from io import StringIO',
        'def sync_input(prompt=""):',
        "    return sys.stdin.readline().rstrip('\\n')",
        'builtins.input = sync_input',
        '_real_stdout = sys.stdout',
        'sys.stdin = StringIO(' + JSON.stringify(String(test.input ?? '')) + ')',
        'sys.stdout = StringIO()',
        'try:',
        '    exec(base64.b64decode("' + encodedCode + '").decode("utf-8"), {"input": sync_input, "__builtins__": builtins}, {})',
        '    _out = sys.stdout.getvalue()',
        'except Exception as e:',
        '    _out = str(e)',
        'sys.stdout = _real_stdout',
        'print(_out, end="")',
      ].join('\n');

      let captured = '';
      const runResult = await runCode(gradingScript, [], {
        interactive: false,
        // Pyodide hands stdout over one line at a time with the newline
        // removed; joined without one, "2\n4\n6" read as "246" and a correct
        // multi-line answer failed the check (2026-11-30).
        onStdout: (t) => { captured += captured ? `\n${t}` : t; },
        onStderr: (t) => { captured += t; },
      });

      if (!runResult.success && runResult.error && runResult.error !== 'Timeout') {
        // Interrupted loop or worker error: report and stop.
        appendLine(runResult.error);
        allPassed = false;
        break;
      }

      const actual = normalizeText(captured);
      const expected = normalizeText(test.expected);
      if (actual.includes(expected)) {
        appendLine(t('codingWorkspace.pass', { n: index + 1 }));
      } else {
        appendLine(t('codingWorkspace.fail', { n: index + 1 }));
        appendLine(`${t('terminal.expected')}: ${expected}`);
        appendLine(`${t('terminal.got')}: ${actual}`);
        allPassed = false;
        break;
      }
    }

    // The browser's run above shows the learner what their code printed. It
    // cannot tell print("[1, 2, 3, 4]") from code that computes it, so before
    // "ส่งคำตอบ" opens the server grades the same code (problemGrader.js, the
    // check that also guards the reward). It used to open on the browser's word
    // alone, and the submit was then refused (2026-11-30).
    if (allPassed && onCheckTask) {
      try {
        const verdict = await onCheckTask({ taskId, code });
        if (!verdict?.accepted) {
          allPassed = false;
          appendLine(t('codingWorkspace.serverRejected'));
          if (verdict?.hint) appendLine(verdict.hint);
        }
      } catch {
        allPassed = false;
        appendLine(t('codingWorkspace.checkFailed'));
      }
    }

    setIsRunning(false);

    if (allPassed) {
      setIsSuccess(true);
      setHasPassedTests(true);
      appendLine(t('codingWorkspace.allPassed'));
    }
  };

  const handleSubmit = async () => {
    if (!hasPassedTests || isSubmitting || !onSubmitTask) return;
    setIsSubmitting(true);
    try {
      const result = await onSubmitTask({ taskId, code });
      appendLine(t('codingWorkspace.rewardLine', { xp: result?.reward?.xp || rewardXp, coins: result?.reward?.coins || rewardCoins }));
      appendLine(result?.message || t('codingWorkspace.submitted'));
      setIsSuccess(true);
      setHasPassedTests(false);
      onTaskSubmitted?.(result);
    } catch (error) {
      const failure = error?.response?.data;
      appendLine(`${t('codingWorkspace.submitError')}: ${failure?.detail || failure?.error || error.message || t('codingWorkspace.submitFallback')}`);
      if (failure?.hint) appendLine(t('coding.tip', { hint: failure.hint }));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleInputKeyDown = (event) => {
    if (event.key === 'Enter' && inputResolverRef.current) {
      appendLine(`${currentPrompt}${currentInput}`);
      inputResolverRef.current(currentInput);
      setInputResolver(null);
      setCurrentInput('');
      setCurrentPrompt('');
    }
  };

  const sendAiMessage = async (customMessage = null) => {
    const messageToSend = customMessage || chatInput;
    if (!messageToSend.trim() || isAiResponding) return;

    let storedUser = {};
    try {
      storedUser = JSON.parse(localStorage.getItem('user') || '{}');
    } catch {
      storedUser = {};
    }
    const userLevel = storedUser?.level || storedUser?.user?.level || 1;
    const newHistory = [...chatHistory, { role: 'user', text: messageToSend }];

    setChatHistory([...newHistory, { role: 'ai', text: t('codingWorkspace.lumiReading'), pending: true }]);
    setChatInput('');

    // Sends the problem, the code and the chat so far. This used to send only
    // `message`, which the server never reads: Lumi saw no question at all.
    const result = await lumi.ask(
      buildLumiMessages({
        title,
        description: instructions,
        expected: example?.output,
        level: userLevel,
        code,
        history: chatHistory,
        userText: messageToSend,
      }),
      (text) => setChatHistory([...newHistory, { role: 'ai', text }]),
      { taskId },
    );

    let text = result.text;
    if (result.stopped) text = text ? `${text} …` : t('codingWorkspace.lumiStopped');
    else if (result.failed && !text) text = t('codingWorkspace.lumiFailed');
    setChatHistory([...newHistory, { role: 'ai', text }]);
  };

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(code);
      appendLine(t('codingWorkspace.copied'));
    } catch {
      appendLine(t('codingWorkspace.copyFailed'));
    }
  };

  const resetCode = () => {
    setCode(initialCode);
    setHasPassedTests(false);
    setIsSuccess(false);
    setTerminalLines([t('codingWorkspace.reset')]);
  };

  const hasInput = String(example?.input ?? '').trim() !== '';
  const brief = (
    <div className="pb-6">
      <div className="px-5 pb-4 pt-4">
        <Link
          to="/learn"
          className="mb-3 inline-flex min-h-target items-center gap-1.5 rounded-lg py-1 text-sm font-semibold text-slate-500 transition-colors hover:text-slate-900"
        >
          <ArrowLeft size={16} aria-hidden="true" />
          {t('codingWorkspace.backToLearn')}
        </Link>
        <p className={`text-sm font-bold ${tone.text}`}>{sectionLabel}</p>
        <h1 className="mt-1 text-xl font-black leading-snug text-slate-900">{title}</h1>
      </div>

      <BriefHeading>{t('codingWorkspace.instructions')}</BriefHeading>
      <div className="space-y-3 px-5 py-4 text-[15px] leading-7 text-slate-800">
        {instructions.map((instruction) => (
          <p key={instruction}><InlineCodeText text={instruction} /></p>
        ))}
        {example && String(example.output ?? '').trim() ? (
          <div className="rounded-xl border border-slate-200 bg-white p-3 font-mono text-[13px] leading-6">
            <p className="mb-1 font-sans text-xs font-bold text-slate-500">{t('codingWorkspace.example')}</p>
            {hasInput ? <p className="whitespace-pre-wrap text-slate-600">{t('codingWorkspace.input')}: {example.input}</p> : null}
            <p className="whitespace-pre-wrap font-bold text-slate-900">{t('codingWorkspace.output')}: {example.output}</p>
          </div>
        ) : null}
        <ol className="space-y-1.5 text-sm text-slate-600">
          <li><span className="font-bold text-slate-800">1.</span> {t('codingWorkspace.step1')}</li>
          <li><span className="font-bold text-slate-800">2.</span> {t('codingWorkspace.step2')}</li>
          <li><span className="font-bold text-slate-800">3.</span> {t('codingWorkspace.step3')}</li>
        </ol>
        {(rewardXp > 0 || rewardCoins > 0) ? (
          <p className="inline-flex items-center gap-2 rounded-lg bg-amber-50 px-3 py-1.5 text-sm font-bold text-amber-800">
            <Coins size={15} aria-hidden="true" />
            {t('codingWorkspace.reward')} +{rewardXp} XP · +{rewardCoins} {t('codingWorkspace.coins')}
          </p>
        ) : null}
        {workspaceNotice ? <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm font-semibold text-amber-800">{workspaceNotice}</p> : null}
      </div>

      <BriefHeading>{t('codingWorkspace.help')}</BriefHeading>
      <div className="px-5 py-4">
        <button
          type="button"
          onClick={() => setIsAiOpen(true)}
          className="flex w-full items-center gap-3 rounded-xl border border-slate-200 bg-white px-3 py-3 text-left transition-colors hover:border-blue-300 hover:bg-blue-50"
        >
          <img src="/data_MiNiGame/NPC_lumi/lumi_smile.png" alt="" className="h-9 w-9 shrink-0 rounded-full bg-sky-50 object-contain" />
          <span className="min-w-0">
            <span className="block text-sm font-bold text-slate-900">{t('codingWorkspace.openAi')}</span>
            <span className="block text-xs text-slate-500">{t('codingWorkspace.aiHint')}</span>
          </span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="mx-auto flex h-full min-h-0 max-w-[1600px] flex-col">
      <CodeWorkbench
        accent={accent === 'rose' ? 'rose' : 'blue'}
        brief={brief}
        fileTabs={<FileTab name="main.py" active onSelect={() => {}} />}
        editor={
          <div data-tour="ai-task-editor" className="h-full">
            <Editor
              height="100%"
              defaultLanguage="python"
              theme="light"
              value={code}
              onChange={(value) => {
                setCode(value || '');
                setHasPassedTests(false);
                setIsSuccess(false);
              }}
              options={{
                fontSize: 15,
                fontFamily: EDITOR_FONT_FAMILY,
                minimap: { enabled: false },
                padding: { top: 12 },
                scrollBeyondLastLine: false,
                lineNumbersMinChars: 3,
                tabSize: 4,
                wordWrap: 'on',
                automaticLayout: true,
              }}
            />
          </div>
        }
        toolbarStart={
          <WorkbenchMenu
            label={t('workbench.moreTools')}
            items={[
              { id: 'copy', icon: Copy, label: t('codingWorkspace.copy'), onClick: copyCode },
              { id: 'reset', icon: RotateCcw, label: t('codingWorkspace.resetLabel'), onClick: resetCode },
              { id: 'lumi', icon: MessageSquareCode, label: t('codingWorkspace.openAi'), onClick: () => setIsAiOpen(true) },
            ]}
          />
        }
        toolbarEnd={
          <>
            <ToolButton icon={Play} onClick={handleRun} disabled={isRunning || isLoading}>
              {t('codingWorkspace.run')}
            </ToolButton>
            {/* One filled button at a time: "check" until the answer passes,
                then "send". Send stays visible but disabled before that, with
                the reason on hover. */}
            {hasPassedTests ? (
              <ToolButton
                icon={isSubmitting ? Loader2 : CheckCircle2}
                busy={isSubmitting}
                primary
                accent={accent === 'rose' ? 'rose' : 'blue'}
                onClick={handleSubmit}
                disabled={isRunning || isLoading || isSubmitting}
                data-tour="ai-task-submit"
              >
                {submitLabel}
              </ToolButton>
            ) : (
              <>
                <ToolButton
                  icon={isRunning && !isWaitingInput ? Loader2 : ListChecks}
                  busy={isRunning && !isWaitingInput}
                  primary
                  accent={accent === 'rose' ? 'rose' : 'blue'}
                  onClick={handleRunTests}
                  disabled={(isRunning || isLoading) && !isWaitingInput}
                  data-tour="ai-task-tests"
                >
                  {t('codingWorkspace.runTests')}
                </ToolButton>
                <span title={t('codingWorkspace.submitHint')} className="hidden sm:inline-flex">
                  <ToolButton icon={Send} disabled data-tour="ai-task-submit">{submitLabel}</ToolButton>
                </span>
              </>
            )}
          </>
        }
        terminal={
          <OutputPanel
            ref={terminalRef}
            title={t('workbench.output')}
            lines={terminalLines}
            emptyText={pythonLoading ? t('codingWorkspace.loading') : isRunning ? t('codingWorkspace.running') : t('codingWorkspace.empty')}
          >
            {isWaitingInput ? (
              <InputPrompt
                prompt={currentPrompt}
                value={currentInput}
                onChange={setCurrentInput}
                onEnter={() => handleInputKeyDown({ key: 'Enter' })}
              />
            ) : null}
          </OutputPanel>
        }
        footer={
          <WorkbenchFooter
            title={title}
            meta={isSuccess && !hasPassedTests ? t('codingWorkspace.solvedMeta') : `${sectionLabel} · ${t('codingWorkspace.rerollsLeft', { n: rerollsRemaining })}`}
            extra={
              <button
                type="button"
                onClick={onReroll}
                disabled={!onReroll || rerollsRemaining <= 0 || rerolling}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-slate-300 px-3 text-sm font-bold text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <RefreshCcw size={15} className={rerolling ? 'animate-spin' : ''} aria-hidden="true" />
                {t('codingWorkspace.reroll')}
              </button>
            }
          />
        }
        lumiOpen={isAiOpen}
        lumiPanel={
          <LumiPanel
            messages={chatHistory}
            quickActions={quickActions}
            responding={isAiResponding}
            onSend={(text) => sendAiMessage(text)}
            onStop={lumi.stop}
            onClear={() => setChatHistory([{ role: 'ai', text: starterMessage }])}
            onClose={() => setIsAiOpen(false)}
          />
        }
        onLumiClose={() => setIsAiOpen(false)}
      />
    </div>
  );
}
