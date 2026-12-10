import React, { useEffect, useMemo, useRef, useState } from "react";
import Editor from "@monaco-editor/react";
import { EDITOR_FONT_FAMILY } from '../utils/editorFont.js';
import { useParams } from "react-router-dom";
import { Trans, useTranslation } from "react-i18next";
import LessonLocked from "../components/learning/LessonLocked";
import { lessonLockFrom } from "../utils/lessonLock.js";
import {
  RotateCcw,
  Play,
  CheckCircle2,
  Copy,
  MessageSquareCode,
  Star,
  Coins,
  Trophy,
  Loader2,
  ArrowLeft,
  CircleHelp,
  Square,
  Plus,
  Trash2,
  FileCode,
  AlertCircle,
  X,
} from "lucide-react";
import useLumiChat from "../hooks/useLumiChat";
import { buildLumiMessages } from "../utils/lumiChat";
import ProgressCelebration from "../components/learning/ProgressCelebration";
import WebTutorialModal from "../components/WebTutorialModal";
import { problemTitle, problemDescription } from "../utils/problemText";
import { getWebTutorial } from "../data/webTutorials";
import { requestJson } from '../config/api-client.js';
import { loadExerciseList } from './exercise-data.js';
import usePyodide from "../hooks/usePyodide";
import friendlyPyError from "../utils/friendlyPyError";
import SkeletonLoading from "../components/ui/Skeleton";
import CodeWorkbench, { BriefHeading, FileTab, ToolButton } from "../components/workbench/CodeWorkbench";
import WorkbenchMenu from "../components/workbench/WorkbenchMenu";
import WorkbenchFooter from "../components/workbench/WorkbenchFooter";
import LumiPanel from "../components/workbench/LumiPanel";
import OutputPanel, { InputPrompt } from "../components/workbench/OutputPanel";
import InlineCodeText from '../components/ui/InlineCodeText.jsx';

function RewardModal({ xp, currency, hasNext, onClose, onNext }) {
  const { t } = useTranslation();
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
      <div className="w-full max-w-sm rounded-2xl bg-white p-8 text-center shadow-2xl">
        <div className="mx-auto mb-5 flex h-20 w-20 items-center justify-center rounded-full bg-amber-100">
          <Trophy size={34} className="text-amber-500" />
        </div>
        <h2 className="mb-2 text-2xl font-extrabold text-slate-900">{t('exercise.passTitle')}</h2>
        <p className="mb-6 text-sm text-slate-500">{t('exercise.passBody')}</p>

        <div className="mb-8 flex gap-4">
          <div className="flex-1 rounded-xl border border-amber-200 bg-amber-50 p-4">
            <Star size={20} className="mx-auto mb-1 text-amber-500" />
            <p className="text-label text-slate-500">{t('exercise.xpEarned')}</p>
            <p className="text-2xl font-black text-amber-600">+{xp}</p>
          </div>
          <div className="flex-1 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
            <Coins size={20} className="mx-auto mb-1 text-emerald-500" />
            <p className="text-label text-slate-500">{t('exercise.coinsEarned')}</p>
            <p className="text-2xl font-black text-emerald-600">+{currency}</p>
          </div>
        </div>

        <div className="flex gap-3">
          <button
            onClick={onClose}
            className="flex-1 rounded-xl bg-slate-200 py-2.5 text-sm font-bold text-slate-700 transition-colors hover:bg-slate-300"
          >
            {t('exercise.close')}
          </button>
          {hasNext ? (
            <button
              onClick={onNext}
              className="flex-1 rounded-xl bg-blue-700 py-2.5 text-sm font-bold text-white transition-colors hover:bg-blue-800"
            >
              {t('exercise.next')}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

// The code being written, kept for this browser tab so Back then Forward
// does not lose it (bug report L17). sessionStorage: it ends with the tab and
// is never sent anywhere.
const draftKey = (userId, exerciseId) => `exercise-draft:${userId || "guest"}:${exerciseId}`;
const readExerciseDraft = (userId, exerciseId) => {
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(draftKey(userId, exerciseId)) || "null");
    return saved && typeof saved === "object" ? saved : null;
  } catch {
    return null;
  }
};
const getEditorLanguage = (fileName = "") => {
  const extension = fileName.toLowerCase().split(".").pop();
  if (extension === "py") return "python";
  if (extension === "json") return "json";
  return "plaintext";
};
const MAX_EXERCISE_FILES = 4;
const isSupportedExerciseFile = (fileName = "") => /\.(py|txt|csv|json)$/i.test(fileName);
const writeExerciseDraft = (userId, exerciseId, files) => {
  try {
    window.sessionStorage.setItem(draftKey(userId, exerciseId), JSON.stringify(files));
  } catch {
    // Storage full or blocked: the page still works, only without the draft.
  }
};

export default function ExercisePage({ lessonId, user, onUserRefresh, onNavigate }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language === "en" ? "en" : "th";
  const params = useParams();
  const resolvedLessonId = lessonId ?? params.lessonId;
  lessonId = resolvedLessonId;
  const [exercises, setExercises] = useState([]);
  const [currentExIdx, setCurrentExIdx] = useState(0);
  const [loadingList, setLoadingList] = useState(true);
  const [fetchError, setFetchError] = useState("");
  // Set when the server says this lesson is still locked (LessonLocked.jsx).
  const [lessonLock, setLessonLock] = useState(null);
  const [progressError, setProgressError] = useState("");
  const [terminalLines, setTerminalLines] = useState([]);
  // Python runs in the shared Web Worker (usePyodide), not on this thread, so an
  // infinite loop in a learner's code is interrupted instead of freezing the tab.
  const { status: pyStatus, runCode, stopRun } = usePyodide();
  const pyReady = pyStatus === "ready";
  // The failing case from the last submission, so the learner can ask Lumi
  // about it. Only set when the SERVER says the answer is wrong.
  const [lastFailure, setLastFailure] = useState(null);
  const [isRunning, setIsRunning] = useState(false);
  const [isExecuting, setIsExecuting] = useState(false);
  const [passedExercises, setPassedExercises] = useState({});
  const [celebrationQueue, setCelebrationQueue] = useState([]);
  const [currentInput, setCurrentInput] = useState("");
  const [currentPrompt, setCurrentPrompt] = useState("");
  const [isAiOpen, setIsAiOpen] = useState(false);
  const [chatHistory, setChatHistory] = useState([
    { role: "ai", text: t("exercise.lumiIntro") }
  ]);
  const [chatInput, setChatInput] = useState("");
  const lumi = useLumiChat();
  const isAiResponding = lumi.isResponding;
  const stopLumi = lumi.stop;
  const [showTutorial, setShowTutorial] = useState(false);
  const openGuide = () => setShowTutorial(true);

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

  const currentEx = exercises[currentExIdx];

  // The problem bank stores every problem in both languages. Read whichever the
  // learner picked, falling back to the other rather than to a blank heading -
  // see client/src/utils/problemText.js.
  const exTitle = (exercise) => problemTitle(lang, exercise);
  const exDescription = (exercise) => problemDescription(lang, exercise);
  const exerciseTutorial = getWebTutorial("exercise-page");

  const appendLine = (text) => setTerminalLines((prev) => [...prev, text]);

// ใน component ExercisePage
const [activeFile, setActiveFile] = useState("main.py");
const [fileContents, setFileContents] = useState({});
const [isCreateFileOpen, setIsCreateFileOpen] = useState(false);
const [newFileName, setNewFileName] = useState("");
const [createFileError, setCreateFileError] = useState("");
const skipDraftSaveRef = useRef(false);
const [filesExerciseId, setFilesExerciseId] = useState(null);
const currentExerciseIdRef = useRef(null);
currentExerciseIdRef.current = currentEx?.exercise_id ?? null;

// เมื่อ currentEx เปลี่ยน ให้โหลดค่าเริ่มต้น
useEffect(() => {
  if (!currentEx) return;
  const savedCode = submittedCodeByExerciseId[Number(currentEx.exercise_id)];
  const contents = {};
  (currentEx.files || []).forEach(file => {
      const name = typeof file === 'string' ? file : file.name;
      const defaultContent = typeof file === 'string' ? "" : (file.content || "");
      contents[name] = name === "main.py" && savedCode ? savedCode : defaultContent;
    });
    if (!Object.hasOwn(contents, "main.py")) contents["main.py"] = currentEx.starter_code || "";

    // Restore this exercise's draft for browser Back/Forward, without saving the
    // previous exercise's files under the newly selected exercise.
    const draft = readExerciseDraft(user?.user_id, currentEx.exercise_id);
    if (draft) {
      Object.keys(contents).forEach((name) => {
        if (typeof draft[name] === "string") contents[name] = draft[name];
      });
    }
    skipDraftSaveRef.current = true;
    setFileContents(contents);
    setFilesExerciseId(currentEx.exercise_id);
    const firstFileName = Object.keys(contents)[0] || "main.py";
    setActiveFile(firstFileName);
  }, [currentEx, submittedCodeByExerciseId, user?.user_id]);

  useEffect(() => {
    if (skipDraftSaveRef.current) {
      skipDraftSaveRef.current = false;
      return;
    }
    if (!currentEx || filesExerciseId !== currentEx.exercise_id || !Object.keys(fileContents).length) return;
    writeExerciseDraft(user?.user_id, currentEx.exercise_id, fileContents);
  }, [fileContents, currentEx, filesExerciseId, user?.user_id]);

  const ALLOWED_EXTENSIONS = ['.py', '.txt', '.csv', '.json'];
  const MAX_FILES = 4;
  const MAX_NAME_LENGTH = 20;

  const handleCreateFileSubmit = (e) => {
    if (e) e.preventDefault();
    if (Object.keys(fileContents).length >= MAX_FILES) { setCreateFileError(`สร้างได้สูงสุด ${MAX_FILES} ไฟล์เท่านั้น`); return; }
    const rawName = newFileName.trim();
    if (!rawName) { setCreateFileError("กรุณาระบุชื่อไฟล์"); return; }
    if (rawName.length > MAX_NAME_LENGTH) { setCreateFileError(`ชื่อไฟล์ต้องยาวไม่เกิน ${MAX_NAME_LENGTH} ตัวอักษร`); return; }
    if (!/^[a-zA-Z0-9_\\-.]+$/.test(rawName)) { setCreateFileError("ชื่อไฟล์ควรมีเฉพาะตัวอักษรภาษาอังกฤษ, ตัวเลข, _ , - และจุด (.)"); return; }
    const dotIndex = rawName.lastIndexOf('.');
    if (dotIndex <= 0 || dotIndex === rawName.length - 1) { setCreateFileError(`กรุณาระบุนามสกุลไฟล์ เช่น ${ALLOWED_EXTENSIONS.join(', ')}`); return; }
    if (!ALLOWED_EXTENSIONS.includes(rawName.slice(dotIndex).toLowerCase())) { setCreateFileError(`นามสกุลไฟล์ไม่ถูกต้อง อนุญาตเฉพาะ: ${ALLOWED_EXTENSIONS.join(', ')}`); return; }
    if (fileContents[rawName] !== undefined) { setCreateFileError("มีไฟล์ชื่อนี้อยู่แล้ว"); return; }
    setFileContents((prev) => ({ ...prev, [rawName]: "" }));
    setActiveFile(rawName);
    setIsCreateFileOpen(false);
    setNewFileName("");
    setCreateFileError("");
  };
  const handleDeleteFile = (fileNameToDelete) => {
    if (fileNameToDelete === "main.py") return;
    setFileContents((prev) => { const updated = { ...prev }; delete updated[fileNameToDelete]; return updated; });
    if (activeFile === fileNameToDelete) setActiveFile("main.py");
  };

  useEffect(() => {
    if (terminalRef.current) {
      terminalRef.current.scrollTop = terminalRef.current.scrollHeight;
    }
  }, [terminalLines]);

  useEffect(() => {
    if (chatEndRef.current) {
      chatEndRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [chatHistory]);

  // Interactive input() for the worker: the worker asks, this shows the prompt in
  // the terminal and resolves once the learner presses Enter (see handleInputKeyDown).
  const requestInputFromLearner = (promptText) => {
    setCurrentPrompt(promptText);
    return new Promise((resolve) => {
      setInputResolver(resolve);
    });
  };

  useEffect(() => {
    let active = true;
    if (!lessonId && lessonId !== 0) {
      setFetchError("exercise.noLesson");
      setLoadingList(false);
      return () => { active = false; };
    }

    const hydrateProgress = async (list) => {
      if (!user?.user_id || user?.isGuest || list.length === 0) return;
      try {
        const rows = await requestJson(`/api/exercises/progress/${encodeURIComponent(lessonId)}/${encodeURIComponent(user.user_id)}`);
        if (!active) return;
        if (!Array.isArray(rows)) throw new Error('Invalid exercise progress response');
        const passedByIndex = {};

        list.forEach((exercise, index) => {
          const row = rows.find(
            (item) => Number(item.exercise_id) === Number(exercise.exercise_id)
          );
          if (row?.is_passed) {
            passedByIndex[index] = true;
          }
        });

        setPassedExercises(passedByIndex);
      } catch (error) {
        if (!active) return;
        setProgressError(error.kind === 'unauthorized' ? 'exercise.progressExpired'
          : error.kind === 'server' ? 'exercise.progressServer'
            : error.kind === 'network' ? 'exercise.progressOffline' : 'exercise.progressFailed');
      }
    };

const loadExercises = async () => {
  setLoadingList(true);
  setFetchError("");
  setProgressError("");
  setPassedExercises({});

  // ฟังก์ชันช่วยจัดการข้อมูลให้มีโครงสร้าง files เสมอ
  const normalizeExercise = (ex) => ({
    ...ex,
    // ตรวจสอบว่ามี files หรือไม่ ถ้าไม่มีให้ใส่ ["main.py"] เป็นค่าเริ่มต้น
    files: ex.files && Array.isArray(ex.files) ? ex.files : ["main.py"],
    starter_code: ex.starter_code || ex.initial_code || "",
    xp_reward: ex.xp_reward || 50,
    currency_reward: ex.currency_reward || 10
  });

  try {
    const list = await loadExerciseList(lessonId);
    if (!active) return;
    if (list.length === 0) {
      setFetchError("exercise.noExercises");
      return;
    }
    const processed = list.map(normalizeExercise);
    setExercises(processed);
    setCurrentExIdx(0);
    await hydrateProgress(processed);
  } catch (error) {
    if (!active) return;
    // A lesson the learning page shows locked, opened by typing its address.
    const lock = lessonLockFrom(error.status, error.body);
    if (lock) {
      setLessonLock(lock);
      return;
    }
    setFetchError(error.kind === 'unauthorized' ? 'exercise.loadExpired'
      : error.kind === 'server' ? 'exercise.loadServer'
        : error.kind === 'network' ? 'exercise.loadOffline'
          : 'exercise.loadFailed');
  } finally {
    if (active) setLoadingList(false);
  }
};

    loadExercises();
    return () => { active = false; };
  }, [lessonId, user?.user_id, user?.isGuest]);

  // A task change starts clean. The greeting reads the language through a ref
  // so a language switch does not discard the chat, the terminal or the draft.
  const greetingRef = useRef(null);
  greetingRef.current = currentEx ? t("exercise.lumiGreeting", { title: problemTitle(lang, currentEx) }) : null;
  useEffect(() => {
    if (!currentEx) return;
    setTerminalLines([]);
    stopLumi();
    setChatInput("");
    setChatHistory([{ role: "ai", text: greetingRef.current }]);
  }, [currentExIdx, currentEx, stopLumi]);

  // Keep the greeting in sync with a language switch until the learner starts chatting.
  useEffect(() => {
    if (!greetingRef.current) return;
    setChatHistory((prev) => (prev.length === 1 && prev[0].role === "ai" && !prev[0].pending ? [{ role: "ai", text: greetingRef.current }] : prev));
  }, [lang]);

const handleRun = async () => {
    if (!pyReady || isRunning || filesExerciseId !== currentEx?.exercise_id) return;
    setTerminalLines([]);
    setIsRunning(true);

    // Every file in the exercise (main.py plus any data/helper files) goes into
    // the worker's filesystem; main.py is the entry point. input()/await input()
    // and top-level await are handled inside the worker (interactive mode), and
    // an infinite loop is interrupted there instead of freezing the tab.
    const exerciseId = currentEx?.exercise_id;
    const files = Object.entries(fileContents).map(([name, content]) => ({
      name,
      type: "file",
      content: content || "",
    }));
    const mainCode = fileContents["main.py"] || "";
    setIsExecuting(true);

    const result = await runCode(mainCode, files, {
      interactive: true,
      mainFileName: "main.py",
      onStdout: (text) => {
        if (text.trim()) appendLine(text);
      },
      onStderr: (text) => appendLine(`Error: ${text}`),
      onInput: requestInputFromLearner,
    });

    if (exerciseId === currentExerciseIdRef.current && result.fsChanges) {
      const createdFiles = result.fsChanges.created?.filter((file) => file.type === "file" && isSupportedExerciseFile(file.name)) || [];
      setFileContents((previous) => {
        const next = { ...previous };
        result.fsChanges.deleted?.forEach((name) => { delete next[name]; });
        createdFiles.forEach((file) => {
          if (Object.keys(next).length < MAX_EXERCISE_FILES || Object.hasOwn(next, file.name)) next[file.name] = file.content || "";
        });
        result.fsChanges.modified?.forEach((file) => {
          if (file.type === "file" && isSupportedExerciseFile(file.name) && Object.hasOwn(next, file.name)) next[file.name] = file.content || "";
        });
        return next;
      });
      if (createdFiles.length) setActiveFile(createdFiles[0].name);
    }

    // A wrong answer is left to the server on Submit; this trial run only shows
    // output. On a real error add the shared Thai explanation. Skip it when the
    // watchdog interrupted a loop (the worker already showed a clear message) or
    // on a hard timeout. No line number: the worker frames do not line up with
    // the editor, and the server's Submit feedback is the line-accurate one.
    // ซิงค์ไฟล์ที่สร้างหรือแก้ไขจาก Python กลับมายัง UI State
    if (result.fsChanges) {
      const { created = [], modified = [] } = result.fsChanges;
      const changes = [...created, ...modified].filter(f => f && f.type === 'file');
      if (changes.length > 0) {
        setFileContents(prev => {
          const updated = { ...prev };
          changes.forEach(f => {
            // อนุญาตให้อัปเดตไฟล์เดิม หรือเพิ่มไฟล์ใหม่ถ้ายังไม่เกินเพดาน MAX_FILES
            if (updated[f.name] !== undefined || Object.keys(updated).length < MAX_FILES) {
              updated[f.name] = f.content || "";
            }
          });
          return updated;
        });
      }
    }

    if (!result.success && !result.interrupted && result.error && result.error !== "Timeout") {
      const explained = friendlyPyError(result.error, i18n.resolvedLanguage);
      if (explained.message) appendLine(explained.message);
    }

    setIsRunning(false);
    setIsExecuting(false);
  };

  const handleStop = () => {
    stopRun();
    inputResolverRef.current = null;
    setCurrentPrompt("");
    setCurrentInput("");
    setIsRunning(false);
    appendLine("--- โค้ดถูกหยุดโดยผู้ใช้ ---");
  };

const handleSubmit = async () => {
    if (!pyReady || isRunning || !currentEx || filesExerciseId !== currentEx.exercise_id) return;

    setIsRunning(true);
    setTerminalLines([t("exercise.checking")]);
    const mainCode = fileContents["main.py"] || "";

    try {
      const result = await requestJson(
        `/api/exercises/${currentEx.exercise_id}/submit`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            user_id: user?.user_id,
            submitted_code: mainCode, // บันทึกโค้ดของไฟล์หลัก
          }),
        }
      );

      setLastFailure(null);
      setPassedExercises((prev) => ({ ...prev, [currentExIdx]: true }));

      if (result?.user) {
        localStorage.setItem("user", JSON.stringify({ ...user, ...result.user }));
        onUserRefresh?.({ ...user, ...result.user });
      }

      appendLine(t("exercise.passedAll"));
      setCelebrationQueue((prev) => [
        ...prev,
        ...(result?.xp_reward || result?.currency_reward
          ? [{
              id: `exercise-success-${Date.now()}`,
              type: "success",
              title: { key: "exercise.celebrateTitle" },
              subtitle: { key: "exercise.celebrateBody" },
              rewards: {
                xp: Number(result?.xp_reward || 0),
                coins: Number(result?.currency_reward || 0),
              },
            }]
          : []),
        ...(result?.celebration?.levelUp
          ? [{
              id: `exercise-level-up-${Date.now()}`,
              type: "levelup",
              title: { key: "exercise.levelUp", params: { level: result?.celebration?.newLevel } },
              subtitle: result?.celebration?.tierChanged
                ? { key: "exercise.tierUp", params: { tier: result?.celebration?.newTier } }
                : { key: "exercise.levelUpBody" },
              previousLevel: Number(result?.celebration?.previousLevel || 1),
              newLevel: Number(result?.celebration?.newLevel || 1),
              rewards: {
                xp: Number(result?.xp_reward || 0),
                coins: Number(result?.currency_reward || 0),
              },
              tierLabel: result?.celebration?.tierChanged
                ? `${result?.celebration?.previousTier} → ${result?.celebration?.newTier}`
                : null,
            }]
          : []),
      ]);
    } catch (error) {
      const body = error?.body;
      appendLine(t("exercise.notPassed", { reason: body?.detail || error?.detail || error?.message || t("exercise.submitFallback") }));
      if (body?.hint) appendLine(t("coding.tip", { hint: body.hint }));
      setLastFailure(body?.hint ? { hint: body.hint, errorLine: body.errorLine } : null);
    } finally {
      setIsRunning(false);
    }
  };

  const handleInputKeyDown = (event) => {
    if (event.key === "Enter" && inputResolverRef.current) {
      appendLine(`${currentPrompt}${currentInput}`);
      inputResolverRef.current(currentInput);
      setInputResolver(null);
      setCurrentInput("");
      setCurrentPrompt("");
    }
  };

  // Restore the exercise's provided files and discard files created by the learner.
  const resetCode = () => {
    if (!currentEx) return;
    const files = currentEx.files?.length ? currentEx.files : [{ name: "main.py" }];
    const fresh = {};
    files.forEach((file) => {
      const name = typeof file === "string" ? file : file.name;
      fresh[name] = name === "main.py" ? currentEx.starter_code || "" : (typeof file === "string" ? "" : file.content || "");
    });
    fresh["main.py"] = currentEx.starter_code || fresh["main.py"] || "";
    setFileContents(fresh);
    setActiveFile("main.py");
    writeExerciseDraft(user?.user_id, currentEx.exercise_id, fresh);
    setTerminalLines([t("codingWorkspace.reset")]);
  };
  const copyCode = async () => {
    try {
      const currentText = fileContents[activeFile] || "";
      await navigator.clipboard.writeText(currentText);
      appendLine(`คัดลอกโค้ดของไฟล์ ${activeFile} แล้ว`);
    } catch {
      appendLine("ไม่สามารถคัดลอกโค้ดได้ในเบราว์เซอร์นี้");
    }
  };

  const openCreateFileDialog = () => {
    setNewFileName("");
    setCreateFileError("");
    setIsCreateFileOpen(true);
  };

  const createFile = (event) => {
    event.preventDefault();
    const name = newFileName.trim();
    if (!name) {
      setCreateFileError(t("codingWorkspace.fileNameRequired"));
      return;
    }
    if (!isSupportedExerciseFile(name) || name.lastIndexOf(".") === 0) {
      setCreateFileError(t("codingWorkspace.invalidFileExtension"));
      return;
    }
    if (/[\\/]/.test(name)) {
      setCreateFileError(t("codingWorkspace.filePathNotAllowed"));
      return;
    }
    if (Object.keys(fileContents).some((file) => file.toLowerCase() === name.toLowerCase())) {
      setCreateFileError(t("codingWorkspace.duplicateFile"));
      return;
    }
    if (Object.keys(fileContents).length >= MAX_EXERCISE_FILES) {
      setCreateFileError(t("codingWorkspace.fileLimit"));
      return;
    }
    setFileContents((previous) => ({ ...previous, [name]: "" }));
    setActiveFile(name);
    setIsCreateFileOpen(false);
    setNewFileName("");
    setCreateFileError("");
  };

  const deleteFile = (name) => {
    if (name === "main.py") return;
    setFileContents((previous) => {
      const next = { ...previous };
      delete next[name];
      return next;
    });
    if (activeFile === name) setActiveFile("main.py");
  };

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(fileContents[activeFile] ?? "");
      appendLine(t("codingWorkspace.copied"));
    } catch {
      appendLine(t("codingWorkspace.copyFailed"));
    }
  };

  const sendAiMessage = async (customMessage = null) => {
    const messageToSend = customMessage || chatInput;
    if (!messageToSend.trim() || isAiResponding) return;

    const nextHistory = [...chatHistory, { role: "user", text: messageToSend }];
    setChatHistory([...nextHistory, { role: "ai", text: t("exercise.lumiReading"), pending: true }]);
    setChatInput("");

    // The request is built in utils/lumiChat.js, shared with the Debug Lab /
    // Challenge workspace and the mini game, and the answer streams in.
    const result = await lumi.ask(
      buildLumiMessages({
        title: exTitle(currentEx),
        description: exDescription(currentEx),
        level: user?.level || 1,
        code: fileContents[activeFile] ?? "",
        history: chatHistory,
        userText: messageToSend,
      }),
      (text) => setChatHistory([...nextHistory, { role: "ai", text }]),
    );

    let text = result.text;
    if (result.stopped) text = text ? `${text} …` : t("exercise.lumiStopped");
    else if (result.failed && !text) text = t("exercise.lumiFailed");
    setChatHistory([...nextHistory, { role: "ai", text }]);
  };

  // The short Thai message covers the ten or so mistakes beginners actually
  // make and costs nothing. This is the way out when it is not enough - and it
  // only runs when the learner asks, so a typo does not spend tokens. It uses
  // the chatbot's model, never the code judge's.
  const askLumiAboutError = () => {
    if (!lastFailure || isAiResponding) return;
    setIsAiOpen(true);
    const parts = [
      t('exercise.askErrorIntro'),
      lastFailure.hint ? t('exercise.askErrorHint', { hint: lastFailure.hint }) : '',
      lastFailure.errorLine ? t('exercise.askErrorLine', { line: lastFailure.errorLine }) : '',
      lastFailure.error ? t('exercise.askErrorPython', { text: String(lastFailure.error).slice(0, 400) }) : '',
      (lastFailure.expected !== undefined)
        ? t('exercise.askErrorExpected', { expected: JSON.stringify(lastFailure.expected), actual: JSON.stringify(lastFailure.actual) })
        : '',
    ].filter(Boolean);
    sendAiMessage(parts.join(String.fromCharCode(10)));
  };

  const completionCount = useMemo(
    () => Object.values(passedExercises).filter(Boolean).length,
    [passedExercises]
  );

  if (loadingList) {
    return (
      <div className="min-h-[70vh] px-4 py-8">
        <SkeletonLoading variant="workspace" label={t("exercise.loadingList")} className="mx-auto max-w-6xl" />
      </div>
    );
  }

  if (lessonLock) {
    return <LessonLocked lock={lessonLock} onBack={() => onNavigate?.("learn")} />;
  }

  if (fetchError || !currentEx) {
    return (
      <div className="mx-auto max-w-3xl rounded-3xl bg-white/90 p-10 text-center shadow-sm">
        <h2 className="text-2xl font-bold text-slate-900">{t("exercise.cannotLoad")}</h2>
        <p className="mt-3 text-slate-600">{fetchError ? t(fetchError, { lessonId }) : t("exercise.notFound")}</p>
      </div>
    );
  }

  const fileNames = filesExerciseId === currentEx.exercise_id
    ? Object.keys(fileContents)
    : (currentEx.files || [{ name: "main.py" }]).map((file) => (typeof file === "string" ? file : file.name));
  const visibleEditorValue = filesExerciseId === currentEx.exercise_id
    ? fileContents[activeFile] || ""
    : currentEx.starter_code || "";
  const isLastExercise = currentExIdx >= exercises.length - 1;
  const backToLesson = () => onNavigate?.("lesson", lessonId);

  const brief = (
    <div className="pb-6">
      <div className="px-5 pb-4 pt-4">
        <button
          type="button"
          onClick={backToLesson}
          className="mb-3 inline-flex min-h-target items-center gap-1.5 rounded-lg py-1 text-sm font-semibold text-slate-500 transition-colors hover:text-slate-900"
        >
          <ArrowLeft size={16} aria-hidden="true" />
          {t("codingWorkspace.backToLearn")}
        </button>
        <p className="text-sm font-bold text-blue-700">{t("exercise.counter", { n: currentExIdx + 1, total: exercises.length })}</p>
        <h1 className="mt-1 text-xl font-black leading-snug text-slate-900">{exTitle(currentEx)}</h1>
        {progressError ? (
          <p role="alert" className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-semibold text-amber-800">{t(progressError)}</p>
        ) : null}
      </div>

      <BriefHeading>{t("codingWorkspace.instructions")}</BriefHeading>
      <div className="px-5 py-4">
        <p className="whitespace-pre-line text-[15px] leading-7 text-slate-800"><InlineCodeText text={exDescription(currentEx)} /></p>
        <ol className="mt-4 space-y-1.5 text-sm text-slate-600">
          <li><span className="font-bold text-slate-800">1.</span> {t("exercise.step1")}</li>
          <li><span className="font-bold text-slate-800">2.</span> <Trans i18nKey="exercise.step2" components={{ b: <span className="font-bold text-slate-800" /> }} /></li>
          <li><span className="font-bold text-slate-800">3.</span> <Trans i18nKey="exercise.step3" components={{ b: <span className="font-bold text-slate-800" /> }} /></li>
        </ol>
        <p className="mt-4 inline-flex items-center gap-2 rounded-lg bg-amber-50 px-3 py-1.5 text-sm font-bold text-amber-800">
          <Coins size={15} aria-hidden="true" />
          {t("exercise.reward", { xp: currentEx.xp_reward || 0, coins: currentEx.currency_reward || 0 })}
        </p>
      </div>

      <BriefHeading>{t("codingWorkspace.help")}</BriefHeading>
      <div className="space-y-2 px-5 py-4">
        <button
          type="button"
          onClick={() => setIsAiOpen(true)}
          className="flex w-full items-center gap-3 rounded-xl border border-slate-200 bg-white px-3 py-3 text-left transition-colors hover:border-blue-300 hover:bg-blue-50"
        >
          <img src="/data_MiNiGame/NPC_lumi/lumi_smile.png" alt="" className="h-9 w-9 shrink-0 rounded-full bg-sky-50 object-contain" />
          <span className="min-w-0">
            <span className="block text-sm font-bold text-slate-900">{t("codingWorkspace.openAi")}</span>
            <span className="block text-xs text-slate-500">{t("codingWorkspace.aiHint")}</span>
          </span>
        </button>
        {lastFailure ? (
          <button
            type="button"
            onClick={askLumiAboutError}
            disabled={isAiResponding}
            className="flex w-full items-center gap-3 rounded-xl border border-red-200 bg-red-50 px-3 py-3 text-left text-sm font-bold text-red-800 transition-colors hover:bg-red-100 disabled:opacity-50"
          >
            <MessageSquareCode size={18} aria-hidden="true" />
            {t("exercise.askError")}
          </button>
        ) : null}
      </div>
    </div>
  );

  const lumiPanel = (
    <LumiPanel
      messages={chatHistory}
      quickActions={[
        { label: t("exercise.qaExplain"), prompt: t("exercise.qaExplainPrompt") },
        { label: t("exercise.qaHint"), prompt: t("exercise.qaHintPrompt") },
        { label: t("exercise.qaReview"), prompt: t("exercise.qaReviewPrompt") },
      ]}
      responding={isAiResponding}
      onSend={(text) => sendAiMessage(text)}
      onStop={lumi.stop}
      onClear={() =>
        setChatHistory([
          { role: "ai", text: t("exercise.lumiGreeting", { title: exTitle(currentEx) }) },
        ])
      }
      onClose={() => setIsAiOpen(false)}
    />
  );

  return (
    <div className="mx-auto flex h-full min-h-0 max-w-[1600px] flex-col">
      <CodeWorkbench
        brief={brief}
        fileTabs={(
          <>
            {fileNames.map((name) => (
              <FileTab
                key={name}
                name={name}
                active={activeFile === name}
                onSelect={() => setActiveFile(name)}
                onDelete={name === "main.py" ? undefined : () => deleteFile(name)}
                deleteLabel={t("codingWorkspace.deleteFile", { name })}
              />
            ))}
            <button
              type="button"
              onClick={openCreateFileDialog}
              disabled={fileNames.length >= MAX_EXERCISE_FILES}
              title={t("codingWorkspace.createFile")}
              aria-label={t("codingWorkspace.createFile")}
              className="inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-slate-600 transition hover:bg-white hover:text-blue-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Plus size={15} aria-hidden="true" />
              <span>{t("codingWorkspace.createFile")}</span>
            </button>
          </>
        )}
        editor={
          <div data-tour="exercise-editor" className="h-full">
            <Editor
              height="100%"
              language={getEditorLanguage(activeFile)}
              theme="light"
              value={visibleEditorValue}
              onChange={(value) => setFileContents((prev) => ({ ...prev, [activeFile]: value || "" }))}
              options={{
                fontFamily: EDITOR_FONT_FAMILY,
                minimap: { enabled: false },
                fontSize: 15,
                lineNumbersMinChars: 3,
                scrollBeyondLastLine: false,
                wordWrap: "on",
                padding: { top: 12 },
                // Re-measure when the box resizes (Lumi opening, the phone
                // switch); Monaco otherwise keeps the size it measured first.
                automaticLayout: true,
              }}
            />
          </div>
        }
        toolbarStart={
          <WorkbenchMenu
            items={[
              { id: "copy", icon: Copy, label: t("codingWorkspace.copy"), onClick: copyCode },
              { id: "reset", icon: RotateCcw, label: t("codingWorkspace.resetLabel"), onClick: resetCode },
              { id: "lumi", icon: MessageSquareCode, label: t("codingWorkspace.openAi"), onClick: () => setIsAiOpen(true) },
            ]}
          />
        }
        toolbarEnd={
          <>
            <ToolButton icon={isExecuting ? Square : Play} onClick={isExecuting ? handleStop : handleRun} disabled={(!pyReady && !isExecuting) || (isRunning && !isExecuting)} data-tour="run-code">
              {isExecuting ? t("codingWorkspace.stop") : t("codingWorkspace.run")}
            </ToolButton>
            <ToolButton icon={isRunning ? Loader2 : CheckCircle2} busy={isRunning} primary onClick={handleSubmit} disabled={!pyReady || isRunning} data-tour="submit-exercise">
              {t("exercise.submit")}
            </ToolButton>
          </>
        }
        terminal={
          <OutputPanel
            ref={terminalRef}
            lines={terminalLines}
            emptyText={pyReady ? t("codingWorkspace.empty") : t("codingWorkspace.loading")}
          >
            {isWaitingInput ? (
              <InputPrompt
                prompt={currentPrompt}
                value={currentInput}
                onChange={setCurrentInput}
                onEnter={() => handleInputKeyDown({ key: "Enter" })}
              />
            ) : null}
          </OutputPanel>
        }
        footer={
          <WorkbenchFooter
            title={exTitle(currentEx)}
            meta={t("exercise.meta", { n: currentExIdx + 1, total: exercises.length, done: completionCount })}
            done={Boolean(passedExercises[currentExIdx])}
            items={exercises.map((exercise, index) => ({
              id: exercise.exercise_id ?? index,
              label: exTitle(exercise) || t("exercise.untitled", { n: index + 1 }),
              done: Boolean(passedExercises[index]),
              active: index === currentExIdx,
              onSelect: () => setCurrentExIdx(index),
            }))}
            listLabel={t("exercise.listLabel")}
            back={currentExIdx > 0
              ? { label: t("exercise.previous"), onClick: () => setCurrentExIdx((index) => Math.max(0, index - 1)) }
              : { label: t("exercise.lesson"), onClick: backToLesson }}
            next={isLastExercise
              ? { label: t("exercise.backToLesson"), onClick: backToLesson, highlight: Boolean(passedExercises[currentExIdx]) }
              : { label: t("exercise.next"), onClick: () => setCurrentExIdx((index) => Math.min(exercises.length - 1, index + 1)), highlight: Boolean(passedExercises[currentExIdx]) }}
          />
        }
        lumiOpen={isAiOpen}
        lumiPanel={lumiPanel}
        onLumiClose={() => setIsAiOpen(false)}
      />

      {isCreateFileOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-[2px]"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setIsCreateFileOpen(false);
          }}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="exercise-create-file-title"
            onSubmit={createFile}
            className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
          >
            <div className="flex items-start justify-between border-b border-slate-100 px-5 py-4">
              <div>
                <h2 id="exercise-create-file-title" className="text-base font-extrabold text-slate-900">
                  {t("codingWorkspace.createFile")}
                </h2>
                <p className="mt-1 text-sm text-slate-500">{t("codingWorkspace.createFilePrompt")}</p>
              </div>
              <button
                type="button"
                onClick={() => setIsCreateFileOpen(false)}
                aria-label={t("exercise.close")}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
              >
                <X size={17} aria-hidden="true" />
              </button>
            </div>
            <div className="px-5 py-4">
              <label htmlFor="exercise-new-file-name" className="mb-1.5 block text-sm font-bold text-slate-700">
                {t("codingWorkspace.fileName")}
              </label>
              <input
                id="exercise-new-file-name"
                autoFocus
                type="text"
                value={newFileName}
                onChange={(event) => {
                  setNewFileName(event.target.value);
                  if (createFileError) setCreateFileError("");
                }}
                placeholder="helper.py"
                aria-invalid={Boolean(createFileError)}
                aria-describedby={createFileError ? "exercise-create-file-error" : "exercise-create-file-hint"}
                className={`w-full rounded-xl border bg-white px-3.5 py-2.5 font-mono text-sm text-slate-900 outline-none transition placeholder:font-sans placeholder:text-slate-400 focus:ring-4 ${createFileError ? "border-red-300 focus:border-red-400 focus:ring-red-100" : "border-slate-300 focus:border-blue-400 focus:ring-blue-100"}`}
              />
              {createFileError ? (
                <p id="exercise-create-file-error" role="alert" className="mt-2 text-sm font-medium text-red-600">
                  {createFileError}
                </p>
              ) : (
                <p id="exercise-create-file-hint" className="mt-2 text-xs text-slate-500">
                  {t("codingWorkspace.fileLimit", { count: MAX_EXERCISE_FILES })} · {t("codingWorkspace.fileExtensions")}
                </p>
              )}
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50/70 px-5 py-3">
              <button
                type="button"
                onClick={() => setIsCreateFileOpen(false)}
                className="rounded-lg px-4 py-2 text-sm font-bold text-slate-600 transition hover:bg-slate-200/70 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
              >
                {t("exercise.close")}
              </button>
              <button
                type="submit"
                className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-bold text-white shadow-sm transition hover:bg-blue-800 focus:outline-none focus-visible:ring-4 focus-visible:ring-blue-200"
              >
                {t("codingWorkspace.createFile")}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      <ProgressCelebration
        event={celebrationQueue[0] || null}
        onClose={() => {
          const shouldAdvance = celebrationQueue.length === 1 && currentExIdx < exercises.length - 1;
          setCelebrationQueue((prev) => prev.slice(1));
          if (shouldAdvance) {
            setCurrentExIdx((prev) => Math.min(exercises.length - 1, prev + 1));
          }
        }}
      />

      {exerciseTutorial ? (
        <>
          <WebTutorialModal
            onOpen={openGuide}
            tutorial={exerciseTutorial}
            isOpen={showTutorial}
            onClose={() => setShowTutorial(false)}
            onComplete={() => setShowTutorial(false)}
          />
        </>
      ) : null}
    </div>
  );
}
