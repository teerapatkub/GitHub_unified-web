import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import { AlertTriangle } from 'lucide-react';
import CodingWorkspace from './CodingWorkspace';
import ProgressCelebration from './ProgressCelebration';
import WebTutorialModal from '../WebTutorialModal';
import { getWebTutorial } from '../../data/webTutorials';
import { API_BASE } from '../../config/api.js';
import SkeletonLoading from '../ui/Skeleton.jsx';
import { useTranslation } from 'react-i18next';
import { nextTaskView } from '../../utils/aiTaskView.js';

// The table holds translation keys; t() runs when the page renders.
const MODE_COPY = {
  exercise: {
    quickActions: [
      { label: 'aiTask.exExplain', prompt: 'aiTask.exExplainPrompt' },
      { label: 'aiTask.exBug', prompt: 'aiTask.exBugPrompt' },
      { label: 'aiTask.exHint', prompt: 'aiTask.exHintPrompt' },
    ],
    sectionLabel: 'aiTask.exerciseSection',
    submitLabel: 'aiTask.submit',
    starter: 'aiTask.starterExercise',
  },
  challenge: {
    quickActions: [
      { label: 'aiTask.chHint', prompt: 'aiTask.chHintPrompt' },
      { label: 'aiTask.chApproach', prompt: 'aiTask.chApproachPrompt' },
      { label: 'aiTask.chBug', prompt: 'aiTask.chBugPrompt' },
    ],
    sectionLabel: 'aiTask.challengeSection',
    submitLabel: 'aiTask.submit',
    starter: 'aiTask.starterChallenge',
  },
};

export default function AiTaskPage({ mode = 'exercise', user, onUserRefresh }) {
  const { t, i18n } = useTranslation();
  // The task is worded in one language, and the server keeps one per language:
  // the cache and the load follow the UI language, a different-language task
  // being a different record. A bank problem has a twin in the other language
  // (same problemId): the workspace keeps the learner's code, chat and terminal
  // across the switch (see aiTaskView.js). A model-generated task has no
  // problemId, so its other-language task is a new problem and starts clean.
  const lang = String(i18n.resolvedLanguage || '').startsWith('en') ? 'en' : 'th';
  const [view, setView] = useState(null);
  const task = view?.task ?? null;
  const shownForRef = useRef(null);
  shownForRef.current = task ? `${user?.user_id}:${mode}` : null;
  const setTask = useCallback((nextTask) => setView((prev) => nextTaskView(prev, nextTask, lang)), [lang]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [rerolling, setRerolling] = useState(false);
  const [celebrationQueue, setCelebrationQueue] = useState([]);
  const [showTutorial, setShowTutorial] = useState(false);
  const openGuide = () => setShowTutorial(true);

  const userId = user?.user_id;
  const modeCopy = MODE_COPY[mode] || MODE_COPY.exercise;
  const tutorial = getWebTutorial(mode === 'challenge' ? 'challenge-page' : 'debug-page');
  const cacheKey = useMemo(
    () => (userId ? `learning-ai-task:${userId}:${mode}:${lang}` : null),
    [lang, mode, userId]
  );
  const alwaysGenerateOnEnter = mode === 'exercise';

  const persistTask = useCallback((nextTask) => {
    if (!cacheKey || !nextTask) return;
    try {
      sessionStorage.setItem(cacheKey, JSON.stringify(nextTask));
    } catch {
      // Ignore cache failures.
    }
  }, [cacheKey]);

  const clearCachedTask = useCallback(() => {
    if (!cacheKey) return;
    try {
      sessionStorage.removeItem(cacheKey);
    } catch {
      // Ignore cache failures.
    }
  }, [cacheKey]);

  const fetchTask = useCallback(async ({ silent = false, forceNew = false } = {}) => {
    if (!userId) return;

    try {
      if (!silent) {
        setLoading(true);
      }
      setError('');

      const response = await axios.get(`${API_BASE}/api/learning/ai-task`, {
        params: { userId, mode, forceNew },
      });

      const nextTask = response.data.task;
      setTask(nextTask);
      persistTask(nextTask);
    } catch (err) {
      setError(err?.response?.data?.error || 'i18n:aiTask.loadFailed');
    } finally {
      if (!silent) {
        setLoading(false);
      }
    }
  }, [mode, persistTask, setTask, userId]);

  useEffect(() => {
    if (!userId) return;

    let cachedTask = null;
    if (!alwaysGenerateOnEnter && cacheKey) {
      try {
        cachedTask = JSON.parse(sessionStorage.getItem(cacheKey) || 'null');
      } catch {
        cachedTask = null;
      }
    }

    if (cachedTask) {
      setTask(cachedTask);
      setLoading(false);
      fetchTask({ silent: true, forceNew: false });
      return;
    }

    // A language switch while a task is on screen loads the twin without the
    // loading screen, which would unmount the workspace and lose the learner's work.
    const sameSlot = shownForRef.current === `${userId}:${mode}`;
    fetchTask({ silent: sameSlot, forceNew: alwaysGenerateOnEnter });
  }, [alwaysGenerateOnEnter, cacheKey, fetchTask, mode, setTask, userId]);

  const handleReroll = useCallback(async () => {
    if (!userId || !task || rerolling) return;

    try {
      setRerolling(true);
      setError('');

      const response = await axios.post(`${API_BASE}/api/learning/ai-task/reroll`, {
        userId,
        mode,
      });

      setTask(response.data.task);
      persistTask(response.data.task);
    } catch (err) {
      setError(err?.response?.data?.error || 'i18n:aiTask.rerollFailed');
    } finally {
      setRerolling(false);
    }
  }, [mode, persistTask, rerolling, setTask, task, userId]);

  const handleSubmitTask = useCallback(async ({ taskId, code }) => {
    // The server runs this code against the task's test cases and decides
    // whether it passed. It used to be told `passed: true` and believe it.
    const response = await axios.post(`${API_BASE}/api/learning/ai-task/submit`, {
      userId,
      taskId,
      mode,
      code,
    });

    if (response.data?.user) {
      localStorage.setItem('user', JSON.stringify(response.data.user));
      onUserRefresh?.(response.data.user);
    }

    clearCachedTask();
    await fetchTask({ silent: false, forceNew: false });
    return response.data;
  }, [clearCachedTask, fetchTask, mode, onUserRefresh, userId]);

  // "ตรวจคำตอบ" asks the server too: the same grading as submit, nothing paid.
  const handleCheckTask = useCallback(async ({ taskId, code }) => {
    const response = await axios.post(`${API_BASE}/api/learning/ai-task/check`, {
      userId,
      taskId,
      mode,
      code,
    });
    return response.data;
  }, [mode, userId]);

  const handleTaskSubmitted = useCallback((result) => {
    const nextQueue = [];

    if (result?.reward?.xp || result?.reward?.coins) {
      nextQueue.push({
        id: `task-success-${Date.now()}`,
        type: 'success',
        title: { key: mode === 'challenge' ? 'aiTask.challengeCleared' : 'aiTask.missionComplete' },
        subtitle: { key: mode === 'challenge' ? 'aiTask.challengeClearedBody' : 'aiTask.missionCompleteBody' },
        rewards: {
          xp: Number(result?.reward?.xp || 0),
          coins: Number(result?.reward?.coins || 0),
        },
      });
    }

    if (result?.celebration?.levelUp) {
      nextQueue.push({
        id: `level-up-${Date.now()}`,
        type: 'levelup',
        title: { key: 'aiTask.levelUp', params: { level: result?.celebration?.newLevel } },
        subtitle: result?.celebration?.tierChanged
          ? { key: 'aiTask.tierUp', params: { tier: result?.celebration?.newTier } }
          : { key: 'aiTask.levelUpBody' },
        previousLevel: Number(result?.celebration?.previousLevel || 1),
        newLevel: Number(result?.celebration?.newLevel || 1),
        rewards: {
          xp: Number(result?.reward?.xp || 0),
          coins: Number(result?.reward?.coins || 0),
        },
        tierLabel: result?.celebration?.tierChanged
          ? `${result?.celebration?.previousTier} → ${result?.celebration?.newTier}`
          : null,
      });
    }

    if (nextQueue.length > 0) {
      setCelebrationQueue((prev) => [...prev, ...nextQueue]);
    }
  }, [mode]);

  const activeCelebration = celebrationQueue[0] || null;
  const closeCelebration = useCallback(() => {
    setCelebrationQueue((prev) => prev.slice(1));
  }, []);

  const errorText = String(error).startsWith('i18n:') ? t(error.slice('i18n:'.length)) : error;

  if (loading) {
    return (
      <div className="h-full rounded-[24px] bg-pysim-surface p-4 sm:p-8">
        <SkeletonLoading variant="workspace" label={alwaysGenerateOnEnter ? t('aiTask.loadingFresh') : t('aiTask.loadingLatest')} />
      </div>
    );
  }

  if (error && !task) {
    return (
      <div className="flex h-full items-center justify-center rounded-[24px] border border-red-200 bg-white/80 p-10 shadow-sm">
        <div className="max-w-md space-y-4 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-red-50 text-red-500">
            <AlertTriangle size={24} />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900">{t('aiTask.loadErrorTitle')}</h2>
            <p className="mt-2 text-sm text-slate-600">{errorText}</p>
          </div>
          <button
            type="button"
            onClick={() => fetchTask({ silent: false, forceNew: alwaysGenerateOnEnter })}
            className="inline-flex items-center gap-2 rounded-2xl bg-slate-900 px-4 py-2.5 text-sm font-bold text-white"
          >
            {t('aiTask.retry')}
          </button>
        </div>
      </div>
    );
  }

  if (!task) return null;

  return (
    <>
    <CodingWorkspace
      user={user}
      taskId={task.taskId}
      resetKey={view.resetKey}
      sectionLabel={modeCopy.sectionLabel ? t(modeCopy.sectionLabel) : task.sectionLabel}
      title={task.title}
      accent={task.accent}
      instructions={task.instructions}
      example={task.example}
      initialCode={task.starterCode}
      starterMessage={t(modeCopy.starter)}
      testCases={task.example ? [{ input: task.example.input, expected: task.example.output }] : []}
      submitLabel={t(modeCopy.submitLabel)}
      quickActions={modeCopy.quickActions.map((action) => ({ label: t(action.label), prompt: t(action.prompt) }))}
      rewardXp={task.rewardXp}
      rewardCoins={task.rewardCoins}
      rerollsRemaining={task.rerollsRemaining}
      onReroll={handleReroll}
      rerolling={rerolling}
      onSubmitTask={handleSubmitTask}
      onCheckTask={handleCheckTask}
      onTaskSubmitted={handleTaskSubmitted}
      workspaceNotice={errorText}
    />
    {tutorial ? (
      <>
        <WebTutorialModal
          onOpen={openGuide}
          tutorial={tutorial}
          isOpen={showTutorial}
          onClose={() => setShowTutorial(false)}
          onComplete={() => setShowTutorial(false)}
        />
      </>
    ) : null}
    <ProgressCelebration event={activeCelebration} onClose={closeCelebration} />
    </>
  );
}
