import React, { useEffect, useMemo, useRef, useState } from "react";
import Editor from "@monaco-editor/react";
import { EDITOR_FONT_FAMILY } from '../utils/editorFont.js';
import { useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { problemTitle, problemDescription } from "../utils/problemText";
import { choiceText, dialogueText } from "../utils/contentText";
import {
  Play,
  CheckCircle2,
  Terminal as TerminalIcon,
  MessageSquareCode,
  Trophy,
  ArrowLeft,
  Lock,
  MapPinned,
  Send,
  X,
  CircleHelp,
  Square,
} from "lucide-react";
import { API_BASE } from '../config/api.js';
import useLumiChat from "../hooks/useLumiChat";
import { buildLumiMessages } from "../utils/lumiChat";
import WebTutorialModal from "../components/WebTutorialModal";
import { getWebTutorial } from "../data/webTutorials";
import usePyodide from "../hooks/usePyodide";
import friendlyPyError from "../utils/friendlyPyError";
import { authMessage } from "../auth/session.js";
import SkeletonLoading from "../components/ui/Skeleton";
import LessonLocked from "../components/learning/LessonLocked";
import { readLessonLock } from "../utils/lessonLock.js";
// เปลี่ยนจากการโหลดใน useEffect แบบเดิม ให้มาใช้ฟังก์ชันช่วย
const loadConfetti = () => {
  return new Promise((resolve) => {
    if (window.confetti) {
      resolve(window.confetti);
    } else {
      const script = document.createElement('script');
      script.src = 'https://cdn.jsdelivr.net/npm/canvas-confetti@1.9.3/dist/confetti.browser.min.js';
      script.onload = () => resolve(window.confetti);
      document.body.appendChild(script);
    }
  });
};
const triggerCelebration = async () => {
  const confettiFunc = await loadConfetti();
  
  // แสดงกระดาษสี
  confettiFunc({
    particleCount: 150,
    spread: 70,
    origin: { y: 0.6 }
  });
};

const LUMI_AVATAR_BASE = "/data_MiNiGame/NPC_lumi";

const getDefaultEndDialogues = (t) => [
  {
    dialogue_id: "default-end-1",
    step_index: 0,
    speaker: "lumi",
    dialogue_text: t("miniGame.endCongrats"),
    emotion: "happy",
    dialogue_phase: "pre_submit",
    branch_key: "end",
    avatar_asset_url: LUMI_AVATAR_BASE,
    bg_image_url: "/data_MiNiGame/locations/classroom.png",
  },
];

const hasBrokenThaiText = (text = "") => {
  const value = String(text || "");
  // Mojibake probe (Thai text that was saved with the wrong encoding), written as
  // code points so it is not mistaken for display text.
  return value.includes("\u0e40\u0e18") && value.includes("\u0e40\u0e19");
};

const getEndDialogues = (rows = [], t) => {
  const validRows = Array.isArray(rows)
    ? rows.filter((dialogue) => dialogue?.dialogue_text && !hasBrokenThaiText(dialogue.dialogue_text))
    : [];
  return validRows.length > 0 ? validRows : getDefaultEndDialogues(t);
};

const getNpcAvatarSrc = (dialogue) => {
  const assetUrl = dialogue?.avatar_asset_url || LUMI_AVATAR_BASE;
  if (/\.(png|jpe?g|webp|gif)$/i.test(assetUrl)) return assetUrl;

  const basePath = assetUrl.replace(/\/$/, "");
  const folderName = basePath.split("/").pop() || "NPC_lumi";
  const npcKey = folderName.replace(/^NPC_/i, "") || "lumi";
  return `${basePath}/${npcKey}_${dialogue?.emotion || "smile"}.png`;
};

// Singleton: ป้องกัน loadPyodide() ถูกเรียกซ้ำเมื่อ component re-mount
// ซึ่งเป็นสาเหตุของ "WebAssembly.Memory(): could not allocate memory"

const parseJsonValue = (value, fallback = null) => {
  if (!value) return fallback;
  if (typeof value === "object") return value;
  if (typeof value === "string") {
    try {
      return JSON.parse(value);
    } catch {
      return fallback;
    }
  }
  return fallback;
};

const parseJsonArray = (value) => {
  const parsed = parseJsonValue(value, []);
  return Array.isArray(parsed) ? parsed : [];
};

const isProgressCompleted = (progress) => {
  const value = progress?.is_completed ?? progress?.completed ?? progress?.completed_this_run;
  return value === true || value === 1 || value === "1" || value === "true";
};

const getVisibleDialogues = (rows = [], isCompleted = false, selectedBranchKey = "default") => {
  const activeBranchKey = selectedBranchKey || "default";
  const defaultPreSubmit = rows.filter((dialogue) =>
    dialogue.dialogue_phase !== "post_submit" && (dialogue.branch_key || "default") === "default"
  );
  const branchPreSubmit = rows.filter((dialogue) =>
    dialogue.dialogue_phase !== "post_submit" && (dialogue.branch_key || "default") === activeBranchKey
  );
  const defaultPostSubmit = rows.filter((dialogue) =>
    dialogue.dialogue_phase === "post_submit" && (dialogue.branch_key || "default") === "default"
  );
  const branchPostSubmit = rows.filter((dialogue) =>
    dialogue.dialogue_phase === "post_submit" && (dialogue.branch_key || "default") === activeBranchKey
  );

  const preSubmit = activeBranchKey !== "default" && branchPreSubmit.length > 0
    ? branchPreSubmit
    : defaultPreSubmit;
  const postSubmit = activeBranchKey !== "default" && branchPostSubmit.length > 0
    ? branchPostSubmit
    : defaultPostSubmit;

  const visibleDialogues = new Set(isCompleted ? [...preSubmit, ...postSubmit] : preSubmit);
  return rows.filter((dialogue) => visibleDialogues.has(dialogue));
};

const getDialogueChoices = (subtopic, dialogue) => {
  if (!dialogue) return [];

  const attachedChoices = Array.isArray(dialogue.choices) ? dialogue.choices : [];
  if (attachedChoices.length > 0) return attachedChoices;

  const dialogueId = String(dialogue.dialogue_id);
  return (Array.isArray(subtopic?.dialogue_choices) ? subtopic.dialogue_choices : [])
    .filter((choice) => String(choice.dialogue_id) === dialogueId);
};

// Branch missions that replace the problem's own title and hint. Maps the
// exercise and branch to a key under miniGame.mission in the locale files.
const MISSION_COPY_KEYS = {
  101: { mood_good: "moodGood", mood_confused: "moodConfused" },
  102: { learn_example: "learnExample", learn_try: "learnTry" },
  103: { ending_understood: "endingUnderstood", ending_review: "endingReview" },
};

const getBranchMissionCopy = (subtopic, branchKey, t) => {
  if (!subtopic) {
    return { title: "", hint: "" };
  }

  const key = MISSION_COPY_KEYS[subtopic.exercise_id]?.[branchKey || "default"];
  if (key) {
    return {
      title: t(`miniGame.mission.${key}.title`),
      // The hint names the submit button, so it uses the label the button shows.
      hint: t(`miniGame.mission.${key}.hint`, { submit: t("miniGame.submit") }),
    };
  }
  return {
    title: subtopic.title,
    hint: subtopic.hint,
  };
};


export default function MiNi_Game({ lessonId, user, onUserRefresh, onNavigate }) {
  const params = useParams();
  const moduleId = Number(params.lessonId ?? lessonId ?? 1);
  // /story/abc gave NaN, the loader skipped it and the page showed "loading"
  // for ever (docs/bug-reports/2026-12-11-pentest.md, finding 6). An id that
  // cannot be a lesson goes straight to the "not found" screen.
  const isValidModuleId = Number.isInteger(moduleId) && moduleId > 0;
  const miniGameTutorial = getWebTutorial("mini-game-page");

  // Which language the problem text is rendered in. Falls back to Thai for any
  // problem that has not been translated yet - see utils/problemText.js.
  const { t, i18n } = useTranslation();
  const lang = i18n.language === "en" ? "en" : "th";

  const [moduleData, setModuleData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  // Set when the server says this lesson is still locked (LessonLocked.jsx).
  const [lessonLock, setLessonLock] = useState(null);
  const [code, setCode] = useState('print("Hello")');
  // ไฟล์เสริมของด่านปัจจุบัน (เช่น data.txt, math_util.py) ดึงมาจาก mini_game_exercises_files
  // เหมือนกับที่ ExercisePage.jsx ใช้ fileContents/activeFile
  const [activeFile, setActiveFile] = useState("main.py");
  const [fileContents, setFileContents] = useState({}); // เก็บเฉพาะไฟล์เสริม (ไม่รวม main.py ซึ่งใช้ state `code`)
  const [dialogueIndex, setDialogueIndex] = useState(0);
  const [showTerminal, setShowTerminal] = useState(false);
  const [terminalLines, setTerminalLines] = useState([]);
  const [rewardModal, setRewardModal] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isDoneSubmitted, setIsDoneSubmitted] = useState(false);
  const [currentSubtopicIndex, setCurrentSubtopicIndex] = useState(0);
  const [submittedNextSubtopicIndex, setSubmittedNextSubtopicIndex] = useState(-1);
  const [progressBySubtopic, setProgressBySubtopic] = useState({});
  const [pendingChoicesBySubtopic, setPendingChoicesBySubtopic] = useState({});
  // Python runs in the shared Web Worker (usePyodide) so an infinite loop in a
  // learner's code is interrupted instead of freezing the tab.
  const { status: pyStatus, runCode, stopRun } = usePyodide();
  const pyReady = pyStatus === "ready";
  const pyError = pyStatus === "error";
  const [isRunning, setIsRunning] = useState(false);
  const [currentInput, setCurrentInput] = useState("");
  const [currentPrompt, setCurrentPrompt] = useState("");
  const [displayedDialogueText, setDisplayedDialogueText] = useState("");
  const [programDialogue, setProgramDialogue] = useState(null);
  const [selectedBranchKey, setSelectedBranchKey] = useState("default");
  const [isAiOpen, setIsAiOpen] = useState(false);
  const [isMapOpen, setIsMapOpen] = useState(false);
  const [chatHistory, setChatHistory] = useState(() => [
    { role: "ai", text: t("miniGame.greeting") },
  ]);
  const [chatInput, setChatInput] = useState("");
  const lumi = useLumiChat();
  const isAiResponding = lumi.isResponding;
  const [showTutorial, setShowTutorial] = useState(false);
  const openGuide = () => setShowTutorial(true);

  const terminalRef = useRef(null);
  const chatEndRef = useRef(null);
  const inputResolverRef = useRef(null);
  // The ref holds the pending input() resolver; the state re-renders the page so the
  // input box appears even when the prompt is empty (bug H1: a bare input() froze the page).
  const [isWaitingInput, setIsWaitingInput] = useState(false);
  const setInputResolver = (resolve) => {
    inputResolverRef.current = resolve;
    setIsWaitingInput(Boolean(resolve));
  };
  const runOutputRef = useRef("");
  const storyInputRef = useRef("");
  const dialogueAudioRef = useRef(null);
  const dialogueTypingTimerRef = useRef(null);
  const skipDialogueTypingRef = useRef(false);
  const outputTargetRef = useRef("terminal");
  const targetDialogueNavigationRef = useRef(null);
  const subtopics = useMemo(() => {
    if (!moduleData) return [];
    const list = Array.isArray(moduleData.subtopics) && moduleData.subtopics.length > 0
      ? [...moduleData.subtopics]   // clone เพื่อไม่ mutate original
      : [moduleData];

    // Each subtopic carries the problem's Thai and English text. Resolve the
    // language once here so every reader downstream - the mission panel, the AI
    // context, the branch copy fallback - gets the same one.
    const localize = (subtopic) => ({
      ...subtopic,
      title: problemTitle(lang, subtopic),
      hint: problemDescription(lang, { description: subtopic.hint, description_en: subtopic.hint_en }),
    });

    const normalizedList = list.map(localize).map((subtopic) => {
      if (String(subtopic.exercise_order ?? "") !== "end") return subtopic;
      const endDialogues = getEndDialogues(subtopic.dialogues, t);
      return {
        ...subtopic,
        title: subtopic.title || t("miniGame.endOfLesson"),
        starter_code: subtopic.starter_code || 'print("Hello")',
        dialogues: endDialogues,
      };
    });

    const hasEnd = normalizedList.some((subtopic) => String(subtopic.exercise_order ?? "") === "end");
    const realSubtopics = normalizedList.filter((subtopic) => String(subtopic.exercise_order ?? "") !== "end");
    if (hasEnd) return normalizedList;
    if (!Array.isArray(moduleData.end_dialogues) || moduleData.end_dialogues.length === 0) return realSubtopics;
    const endDialogues = getEndDialogues(moduleData.end_dialogues, t);
    return [
      ...realSubtopics,
      {
        exercise_id: "end",
        lesson_id: moduleData.lesson_id ?? moduleId,
        exercise_order: "end",
        title: t("miniGame.endOfLesson"),
        starter_code: 'print("Hello")',
        dialogues: endDialogues,
      },
    ];
  }, [moduleData, lang, moduleId, t]);

  const currentSubtopic = subtopics[currentSubtopicIndex] ?? null;
  const getSubtopicIndexForBranch = (branchKey = "") => {
    const key = String(branchKey || "").trim();
    if (!key || key === "default") return -1;
    return subtopics.findIndex((subtopic) =>
      String(subtopic.exercise_order ?? subtopic.order_index ?? subtopic.branch_key ?? "") === key
    );
  };
  const currentProgress = currentSubtopic
    ? progressBySubtopic[currentSubtopic.exercise_id]
    : null;
// เปลี่ยนจากการเช็ค property ที่ไม่มีอยู่ ให้เช็คที่ตัว Object ของ progress เอง
// ใน MiNi_Game.jsx
useEffect(() => {
  console.log("Progress Map Object:", progressBySubtopic);
  console.log("Current Subtopic ID:", currentSubtopic?.exercise_id);
}, [progressBySubtopic, currentSubtopic]);

const isCurrentSubtopicCompleted = useMemo(() => {
  if (!currentSubtopic || !currentSubtopic.exercise_id) return false;
  
  // บังคับเปลี่ยนเป็น String ทั้งคู่ เพื่อให้ตรงกับ Key ที่เก็บไว้ใน progressMap
  const currentId = String(currentSubtopic.exercise_id);
  return isProgressCompleted(progressBySubtopic[currentId]);
}, [currentSubtopic, progressBySubtopic]);

  const pendingChoice = currentSubtopic
    ? pendingChoicesBySubtopic[currentSubtopic.exercise_id]
    : null;
  const dialogues = useMemo(() => {
    const rows = currentSubtopic?.dialogues ?? [];
    return getVisibleDialogues(rows, isDoneSubmitted, selectedBranchKey);
  }, [currentSubtopic, isDoneSubmitted, selectedBranchKey]);
  const currentMissionCopy = useMemo(
    () => getBranchMissionCopy(currentSubtopic, selectedBranchKey, t),
    [currentSubtopic, selectedBranchKey, t]
  );
  const terminalLogic = currentSubtopic?.terminal_logic ?? [];
  const currentDialogue = dialogues[dialogueIndex] ?? null;
  const canShowCurrentDialogueChoices = isDoneSubmitted;
  const currentDialogueChoices = programDialogue || !canShowCurrentDialogueChoices
    ? []
    : getDialogueChoices(currentSubtopic, currentDialogue);
  const moduleHasDialogueChoices = useMemo(() => subtopics.some((subtopic) => (
    (subtopic.dialogue_choices || []).length > 0
    || (subtopic.dialogues || []).some((dialogue) => getDialogueChoices(subtopic, dialogue).length > 0)
  )), [subtopics]);
  const currentDialogueText = programDialogue?.text
    ?? (currentDialogue ? dialogueText(currentDialogue, lang) || undefined : undefined)
    ?? (String(currentSubtopic?.exercise_order ?? "") === "end"
      ? getDefaultEndDialogues(t)[0].dialogue_text
      : t("miniGame.noDialogue"));
  const isProgramDialogue = Boolean(programDialogue);
  const isDialogueTyping = !isProgramDialogue && displayedDialogueText.length < currentDialogueText.length;
  const sceneBackgroundImage = currentDialogue?.bg_image_url || currentSubtopic?.scene_background_image || moduleData?.scene_background_image || "";
  const sceneBackgroundUrl = sceneBackgroundImage
    ? sceneBackgroundImage.startsWith("http") || sceneBackgroundImage.startsWith("/")
      ? sceneBackgroundImage
      : `${API_BASE}/uploads/${sceneBackgroundImage}`
    : "/data_MiNiGame/cat.jpg";

  const conversationMap = useMemo(() => {
    const subtopicIndexByDialogueId = new Map();
    subtopics.forEach((subtopic, index) => {
      (subtopic.dialogues || []).forEach((dialogue) => {
        subtopicIndexByDialogueId.set(String(dialogue.dialogue_id), index);
      });
    });

    return subtopics.map((subtopic, index) => {
      const choices = new Map();
      (subtopic.dialogue_choices || []).forEach((choice) => {
        const key = choice.choice_id ?? `${choice.dialogue_id}:${choice.choice_order}:${choice.choice_text}`;
        choices.set(String(key), choice);
      });
      (subtopic.dialogues || []).forEach((dialogue) => {
        getDialogueChoices(subtopic, dialogue).forEach((choice) => {
          const key = choice.choice_id ?? `${choice.dialogue_id}:${choice.choice_order}:${choice.choice_text}`;
          choices.set(String(key), choice);
        });
      });

      const branches = [...choices.values()].flatMap((choice) => {
        const targetId = choice.next_dialogue_id;
        if (targetId === null || targetId === undefined) return [];

        const destinationIndex = subtopicIndexByDialogueId.get(String(targetId));
        if (destinationIndex === undefined || destinationIndex === index) return [];
        return [{
          destinationIndex,
          dialogueId: String(targetId),
          choice, // shown with choiceText(choice, lang) at render time
        }];
      });

      return {
        subtopic,
        title: index === currentSubtopicIndex
          ? currentMissionCopy.title || subtopic.title
          : subtopic.title,
        index,
        isCurrent: index === currentSubtopicIndex,
        isCompleted: isProgressCompleted(progressBySubtopic[String(subtopic.exercise_id)]),
        isEnd: String(subtopic.exercise_order ?? "") === "end",
        branches,
      };
    });
  }, [currentMissionCopy.title, currentSubtopicIndex, progressBySubtopic, subtopics]);

  const conversationLayers = useMemo(() => {
    if (conversationMap.length === 0) return [];

    const branchTargetIndexes = new Set(
      conversationMap.flatMap((node) =>
        node.branches.map((branch) => branch.destinationIndex)
      )
    );
    const endNodeIndex = conversationMap.findIndex((node) => node.isEnd);
    const getChildren = (node) => {
      const branchDestinations = node.branches
        .map((branch) => branch.destinationIndex)
        .filter((destinationIndex) => destinationIndex >= 0 && destinationIndex !== node.index);
      if (branchDestinations.length > 0) return [...new Set(branchDestinations)];
      if (node.isEnd) return [];
      if (endNodeIndex >= 0 && branchTargetIndexes.has(node.index)) return [endNodeIndex];
      return node.index + 1 < conversationMap.length ? [node.index + 1] : [];
    };

    const layers = [];
    const visited = new Set();
    let frontier = [0];

    while (frontier.length > 0) {
      const nextFrontier = [];
      const currentLayer = frontier.filter((index) => !visited.has(index));
      currentLayer.forEach((index) => visited.add(index));
      if (currentLayer.length === 0) break;
      layers.push(currentLayer);

      currentLayer.forEach((index) => {
        getChildren(conversationMap[index]).forEach((childIndex) => {
          if (!visited.has(childIndex) && !nextFrontier.includes(childIndex)) nextFrontier.push(childIndex);
        });
      });
      frontier = nextFrontier;
    }

    const remaining = conversationMap
      .map((node) => node.index)
      .filter((index) => !visited.has(index));
    if (remaining.length > 0) layers.push(remaining);

    return layers.map((layer) => layer.map((index) => ({
      ...conversationMap[index],
      children: getChildren(conversationMap[index]),
    })));
  }, [conversationMap]);
  const isAtLastDialogue = dialogueIndex >= Math.max(dialogues.length - 1, 0);
  const canSubmit = Boolean(
    currentSubtopic
    && (isProgramDialogue || isAtLastDialogue)
    && (currentDialogueChoices.length === 0 || !isCurrentSubtopicCompleted)
  );

  const getTerminalLineClassName = (line = "") => {
    if (line.startsWith("✓") || line.startsWith("PASS") || line.startsWith("Correct") || line.startsWith("Output:")) {
      return "text-emerald-400";
    }
    if (
      line.startsWith("✗") ||
      line.startsWith("FAIL") ||
      line.startsWith("Error:") ||
      line.startsWith("System Error:") ||
      line.startsWith("Submit Error:") ||
      line.startsWith("Hint:")
    ) {
      return "text-red-400";
    }
    if (
      line.startsWith("Expected:") ||
      line.startsWith("Got:") ||
      line.startsWith("Failed to load")
    ) {
      return "text-yellow-400";
    }
    if (line.startsWith("---") || line.startsWith(">")) {
      return "text-blue-400 font-semibold";
    }
    return "text-gray-300";
  };

  // นำ useEffect นี้ไปวางไว้ใกล้ๆ กับ useEffect อื่นๆ ในไฟล์
useEffect(() => {
  if (rewardModal) {
    triggerCelebration();
  }
}, [rewardModal]); // เอฟเฟกต์จะทำงานทันทีที่ rewardModal มีค่า (หมายถึง MISSION CLEAR)

  useEffect(() => {
    if (terminalRef.current) {
      terminalRef.current.scrollTop = terminalRef.current.scrollHeight;
    }
  }, [terminalLines, showTerminal]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [chatHistory, isAiOpen]);

  useEffect(() => {
    setDisplayedDialogueText(isProgramDialogue ? currentDialogueText : "");

    if (showTerminal || isProgramDialogue) return undefined;
    if (skipDialogueTypingRef.current) {
      skipDialogueTypingRef.current = false;
      setDisplayedDialogueText(currentDialogueText);
      return undefined;
    }

    if (!dialogueAudioRef.current) {
      dialogueAudioRef.current = new Audio("/data_MiNiGame/universfield-morse-code-131798.mp3");
      dialogueAudioRef.current.loop = true;
      dialogueAudioRef.current.volume = 0.22;
    }

    const audio = dialogueAudioRef.current;
    audio.currentTime = 0;
    audio.play().catch(() => {
      // Browser autoplay policy may block audio until the user clicks once.
    });

    let index = 0;
    dialogueTypingTimerRef.current = window.setInterval(() => {
      index += 1;
      setDisplayedDialogueText(currentDialogueText.slice(0, index));

      if (index >= currentDialogueText.length) {
        window.clearInterval(dialogueTypingTimerRef.current);
        dialogueTypingTimerRef.current = null;
        audio.pause();
        audio.currentTime = 0;
      }
    }, 28);

    return () => {
      window.clearInterval(dialogueTypingTimerRef.current);
      dialogueTypingTimerRef.current = null;
      audio.pause();
      audio.currentTime = 0;
    };
  }, [currentDialogueText, showTerminal, isProgramDialogue]);

  useEffect(() => {
    const handleStorySpacebar = (event) => {
      if (event.code !== "Space") return;

      if (rewardModal) {
        event.preventDefault();
        return;
      }

      if (programDialogue?.type === "submission-result") {
        event.preventDefault();
        if (isSubmitting) return;
        if (!event.repeat) setProgramDialogue(null);
        return;
      }

      if (programDialogue?.type === "grading-status") {
        event.preventDefault();
        return;
      }

      const target = event.target;
      if (target instanceof HTMLElement && target.closest(
        'input, textarea, select, button, a, [contenteditable="true"], .monaco-editor'
      )) return;
      if (isAiOpen || isMapOpen || showTutorial) return;
      if (isSubmitting || event.repeat) {
        event.preventDefault();
        return;
      }

      if (!showTerminal && !isProgramDialogue && isDialogueTyping) {
        event.preventDefault();
        window.clearInterval(dialogueTypingTimerRef.current);
        dialogueTypingTimerRef.current = null;
        dialogueAudioRef.current?.pause();
        if (dialogueAudioRef.current) dialogueAudioRef.current.currentTime = 0;
        setDisplayedDialogueText(currentDialogueText);
        return;
      }

      if (!showTerminal && !isProgramDialogue
        && (currentDialogueChoices.length === 0 || !canShowCurrentDialogueChoices)
        && dialogueIndex < dialogues.length - 1) {
        event.preventDefault();
        setDialogueIndex((index) => Math.min(index + 1, dialogues.length - 1));
        return;
      }

      if (currentDialogueChoices.length > 0 && canShowCurrentDialogueChoices) {
        event.preventDefault();
      }

      if (!showTerminal && !isProgramDialogue && isDoneSubmitted
        && currentDialogueChoices.length === 0
        && dialogueIndex >= dialogues.length - 1
        && submittedNextSubtopicIndex >= 0) {
        event.preventDefault();
        setProgramDialogue(null);
        setCurrentSubtopicIndex(submittedNextSubtopicIndex);
        setIsDoneSubmitted(false);
      }
    };

    window.addEventListener("keydown", handleStorySpacebar);
    return () => window.removeEventListener("keydown", handleStorySpacebar);
  }, [
    currentDialogueChoices.length,
    currentDialogueText,
    canShowCurrentDialogueChoices,
    dialogueIndex,
    dialogues.length,
    isAiOpen,
    isDialogueTyping,
    isDoneSubmitted,
    isMapOpen,
    isProgramDialogue,
    isSubmitting,
    programDialogue,
    rewardModal,
    showTerminal,
    showTutorial,
    submittedNextSubtopicIndex,
  ]);

  const appendTerminalLine = (text) => {
    setTerminalLines((prev) => [...prev, text]);
  };

  // Interactive input() for the worker: show the prompt and resolve when the
  // learner presses Enter (see handleInputKeyDown).
  const requestInputFromLearner = (promptText = "") => {
    setCurrentPrompt(String(promptText || ""));
    setCurrentInput("");
    return new Promise((resolve) => {
      setInputResolver(resolve);
    });
  };

  // Route the worker's stdout the way the old main-thread handler did: accumulate
  // it, stream it into the story dialogue while a story run is active, and echo
  // it to the terminal.
  const handleWorkerStdout = (text) => {
    const value = String(text ?? "");
    if (!value) return;
    runOutputRef.current += value;
    if (outputTargetRef.current === "story") {
      setProgramDialogue((prev) => (prev ? { text: `${prev.text || ""}${value}` } : prev));
    }
    value.split(/\r?\n/).forEach((line) => {
      if (line.trim()) appendTerminalLine(line);
    });
  };
  const handleWorkerStderr = (text) => appendTerminalLine(`Error: ${String(text ?? "").trim()}`);

  // Memoize userId to prevent infinite loops from unstable prop references
  const userId = useMemo(() => {
    return user?.isGuest ? null : (user?.user_id ?? user?.id ?? null);
  }, [user?.id, user?.isGuest, user?.user_id]);

// === ยุบรวมเหลือชุดเดียว ดึงข้อมูลครบจบในหนึ่งเดียว ไม่ยิงซ้ำซ้อน 100% ===
useEffect(() => {
    if (!isValidModuleId) return;

    let active = true;

const loadGameData = async () => {
  try {
    setLoading(true);
    setError(null);
    setLessonLock(null);

    // 1. ดึงข้อมูลโครงสร้างหลักจากโมดูล
    const res = await fetch(`${API_BASE}/api/mini-game/modules/${moduleId}`);
    const lock = await readLessonLock(res);
    if (lock) {
      if (active) setLessonLock(lock);
      return;
    }
    if (!res.ok) throw new Error("i18n:miniGame.loadStructureFailed");
    const data = await res.json();

    if (!active) return;

    // end_dialogues arrive with the module itself. A separate
    // /end-dialogues request used to follow here; the server never had that
    // route, so every story stage made a request that answered 404
    // (docs/bug-reports/2026-12-11-pentest.md, finding 7).

    setModuleData(data);

    // 2. ดึงข้อมูล Progress และ Map ข้อมูลด้วย String key เพื่อป้องกันปัญหา Type Mismatch
    let progressMap = {};
    if (userId) {
      try {
        const progRes = await fetch(`${API_BASE}/api/mini-game/modules/${moduleId}/progress/${userId}`);
        if (progRes.ok) {
          const progressRows = await progRes.json();
          
          // ปรับปรุง: บังคับใช้ String เป็น Key เสมอ
          progressMap = (Array.isArray(progressRows) ? progressRows : [progressRows]).reduce((acc, item) => {
            const exerciseId = item.exercise_id ?? item.mini_game_module_id;
            if (exerciseId !== undefined && exerciseId !== null) {
              acc[String(exerciseId)] = item;
            }
            return acc;
          }, {});
          
          setProgressBySubtopic(progressMap);
        }
      } catch {
        console.warn("Could not load MiNi Game progress");
      }
    }

    // 3. กำหนดค่าเริ่มต้นของ Code
    const subtopicList = Array.isArray(data.subtopics) ? data.subtopics : [data];
    const firstSubtopic = subtopicList[0];

    // ปรับปรุง: ตรวจสอบ Key ด้วย String
    const savedProgress = firstSubtopic ? progressMap[String(firstSubtopic.exercise_id)] : null;
    setCode(savedProgress?.submitted_code || firstSubtopic?.starter_code || 'print("Hello")');

  } catch (err) {
    if (active) setError(err.message);
  } finally {
    if (active) setLoading(false);
  }
};

    loadGameData();
    return () => { active = false; };
  }, [isValidModuleId, moduleId, userId]);
  
  // A stage change starts a fresh chat. The greeting reads the language through
  // a ref so switching language does not discard the code, chat or terminal.
  const greetingRef = useRef(null);
  greetingRef.current = currentSubtopic
    ? t("miniGame.stageGreeting", { title: currentSubtopic.title || moduleData?.title || t("miniGame.thisMiniGame") })
    : t("miniGame.greeting");

  // The reset runs only when the stage changes. It reads the stage and its
  // saved progress through a ref: progress updates after every submit, and
  // re-running then would throw away the code on screen.
  const stageStateRef = useRef(null);
  stageStateRef.current = { currentSubtopic, progressBySubtopic };

  useEffect(() => {
    const { currentSubtopic, progressBySubtopic } = stageStateRef.current;
    if (!currentSubtopic) return;
    const progress = progressBySubtopic[currentSubtopic.exercise_id];
    setCode(progress?.submitted_code || currentSubtopic.starter_code || 'print("Hello")');

    // โหลดไฟล์เสริมของด่านนี้ (data.txt, math_util.py, ฯลฯ) มาใส่แท็บไฟล์
    const subtopicFiles = Array.isArray(currentSubtopic.files) ? currentSubtopic.files : [];
    const extraFileContents = {};
    subtopicFiles.forEach((file) => {
      const name = typeof file === "string" ? file : file.name;
      if (!name || name === "main.py") return;
      extraFileContents[name] = typeof file === "string" ? "" : (file.content || "");
    });
    setFileContents(extraFileContents);
    setActiveFile("main.py");

    const targetNavigation = targetDialogueNavigationRef.current;
    const activeBranchKey = targetNavigation?.branchKey
      || (String(currentSubtopic.exercise_order ?? "") === "end"
        ? "end"
        : progress?.selected_branch_key || "default");
    const availableDialogues = getVisibleDialogues(
      currentSubtopic.dialogues || [],
      false,
      activeBranchKey
    );
    const targetDialogueIndex = targetNavigation
      ? availableDialogues.findIndex(
        (dialogue) => String(dialogue.dialogue_id) === targetNavigation.dialogueId
      )
      : -1;
    setDialogueIndex(targetDialogueIndex >= 0 ? targetDialogueIndex : 0);
    targetDialogueNavigationRef.current = null;
    setSubmittedNextSubtopicIndex(-1);
    setIsDoneSubmitted(false);
    setShowTerminal(false);
    setTerminalLines([]);
    setCurrentInput("");
    setCurrentPrompt("");
    setProgramDialogue(null);
    setInputResolver(null);
    // Reset branch key เป็น progress ที่บันทึกไว้ หรือ default
    setSelectedBranchKey(activeBranchKey);
    setChatHistory([{ role: "ai", text: greetingRef.current }]);
    setChatInput("");
  }, [currentSubtopic?.exercise_id]);

  // While the chat is still only the greeting, it follows a language switch.
  useEffect(() => {
    setChatHistory((prev) => (
      prev.length === 1 && prev[0].role === "ai" && !prev[0].pending
        ? [{ role: "ai", text: greetingRef.current }]
        : prev
    ));
  }, [lang]);

  const requiredSyntax = useMemo(
    () => parseJsonArray(currentSubtopic?.required_syntax_json),
    [currentSubtopic?.required_syntax_json]
  );

  const requiredVars = useMemo(
    () => parseJsonArray(currentSubtopic?.required_vars_json),
    [currentSubtopic?.required_vars_json]
  );

  const validateCode = () => {
    const errors = [];

    requiredSyntax.forEach((syntaxItem) => {
      if (!code.includes(String(syntaxItem))) {
        errors.push(t("miniGame.missingSyntax", { item: syntaxItem }));
      }
    });

    requiredVars.forEach((varName) => {
      const regex = new RegExp(`\\b${String(varName)}\\b`);
      if (!regex.test(code)) {
        errors.push(t("miniGame.missingVariable", { name: varName }));
      }
    });

    const openBrackets = (code.match(/\(/g) || []).length;
    const closeBrackets = (code.match(/\)/g) || []).length;
    if (openBrackets !== closeBrackets) {
      errors.push(t("miniGame.bracketsUnbalanced"));
    }

    const doubleQuotes = (code.match(/"/g) || []).length;
    const singleQuotes = (code.match(/'/g) || []).length;
    if (doubleQuotes % 2 !== 0 || singleQuotes % 2 !== 0) {
      errors.push(t("miniGame.quotesUnbalanced"));
    }

    return errors;
  };

  const resolveTerminalReply = () => {
    const output = runOutputRef.current.trim() || t("miniGame.noOutput");
    const matchedLogic = terminalLogic.find((item) => output.includes(item.trigger_input));
    return {
      output,
      reply: matchedLogic?.reply_text || null,
    };
  };

  // เขียนไฟล์เสริมทั้งหมด (data.txt, math_util.py, ฯลฯ) ลงใน Pyodide VFS
  // ก่อนรันโค้ด เพื่อให้ main.py เปิด/import ไฟล์เหล่านี้ได้ เหมือนกับ ExercisePage.jsx
  // Extra files (data.txt, helper modules, ...) handed to the worker so main.py
  // can open/import them; the worker writes them into its filesystem.
  const getExtraFiles = () =>
    Object.entries(fileContents).map(([name, content]) => ({ name, type: "file", content: content || "" }));

  const runCodeInTerminal = async () => {
    if (isRunning) {
      return { ok: false, output: "", reply: null };
    }

    if (!pyReady) {
      setShowTerminal(true);
      setTerminalLines([
        pyError
          ? `Error: ${t("miniGame.pyLoadFailed")}`
          : t("miniGame.pyLoading"),
      ]);
      return { ok: false, output: "", reply: null };
    }

    outputTargetRef.current = "terminal";
    setShowTerminal(true);
    setTerminalLines(["$ python main.py"]);
    setIsRunning(true);
    runOutputRef.current = "";

    const result = await runCode(code, getExtraFiles(), {
      interactive: true,
      mainFileName: "main.py",
      onInput: requestInputFromLearner,
      onStdout: handleWorkerStdout,
      onStderr: handleWorkerStderr,
    });
    setIsRunning(false);
    setCurrentPrompt("");
    setCurrentInput("");
    setInputResolver(null);

    if (!result.success && !result.interrupted && result.error && result.error !== "Timeout") {
      const explained = friendlyPyError(result.error, i18n.resolvedLanguage);
      if (explained.message) appendTerminalLine(explained.message);
    }
    const { output, reply } = resolveTerminalReply();
    appendTerminalLine(`--- ${t("miniGame.programFinished")} ---`);
    return { ok: result.success, output, reply };
  };

  const runCodeInStory = async () => {
    if (isRunning) {
      return { ok: false, output: "", reply: null };
    }

    if (!pyReady) {
      setProgramDialogue({
        text: pyError ? t("miniGame.pyLoadFailed") : t("miniGame.pyLoading"),
      });
      return { ok: false, output: "", reply: null };
    }

    outputTargetRef.current = "story";
    setShowTerminal(false);
    setProgramDialogue({ text: "" });
    storyInputRef.current = "";
    setIsRunning(true);
    runOutputRef.current = "";

    const result = await runCode(code, getExtraFiles(), {
      interactive: true,
      mainFileName: "main.py",
      onInput: requestInputFromLearner,
      onStdout: handleWorkerStdout,
      onStderr: handleWorkerStderr,
    });
    setIsRunning(false);
    setCurrentPrompt("");
    setCurrentInput("");
    setInputResolver(null);

    if (!result.success && !result.interrupted && result.error && result.error !== "Timeout") {
      const explained = friendlyPyError(result.error, i18n.resolvedLanguage);
      if (explained.message) setProgramDialogue({ text: explained.message });
    }
    const output = runOutputRef.current.trim();
    setProgramDialogue((prev) => {
      const existing = String(prev?.text || "").trim();
      return { text: existing || output || t("miniGame.noOutput") };
    });
    return { ok: result.success, output: output || t("miniGame.noOutput"), reply: null };
  };

  const handleRunOnly = async () => {
    await runCodeInTerminal();
  };

  const handleViewToggle = () => {
    if (showTerminal && isRunning) {
      stopRun();
      setInputResolver(null);
      setCurrentPrompt("");
      setCurrentInput("");
      setIsRunning(false);
    }
    setShowTerminal((value) => !value);
  };

  const getMiniGameChatFallback = (message = "") => {
    const combined = `${message}\n${currentMissionCopy.title || ""}\n${currentMissionCopy.hint || ""}\n${code}`.toLowerCase();
    if (combined.includes("vat") || combined.includes("ภาษี") || combined.includes("1.07") || combined.includes("vat_total")) { // i18n-ignore: "ภาษี" matches Thai problem text from the database
      return [
        t("miniGame.vatFallbackIntro"),
        t("miniGame.vatFallbackStep"),
        "```python",
        'print("ราคารวมทั้งหมดคือ:", vat_total)', // i18n-ignore: Python code sample, not UI text
        "```",
      ].join("\n");
    }

    return currentMissionCopy.hint
      ? t("miniGame.chatFallbackHint", { hint: currentMissionCopy.hint })
      : t("miniGame.chatFallbackGeneric");
  };

  const sendAiMessage = async () => {
    const messageToSend = chatInput.trim();
    if (!messageToSend || isAiResponding) return;

    const nextHistory = [...chatHistory, { role: "user", text: messageToSend }];
    setChatHistory([...nextHistory, { role: "ai", text: t("miniGame.lumiThinking"), pending: true }]);
    setChatInput("");

    // This used to send `message` and loose fields the server never read, so
    // Lumi answered without seeing the question (2026-11-12).
    const result = await lumi.ask(
      buildLumiMessages({
        title: currentMissionCopy.title || currentSubtopic?.title || moduleData?.title || "",
        description: currentMissionCopy.hint || currentSubtopic?.hint || "",
        level: user?.level || 1,
        code,
        history: chatHistory,
        userText: messageToSend,
      }),
      (text) => setChatHistory([...nextHistory, { role: "ai", text }]),
    );

    let text = result.text;
    if (result.stopped) text = text ? `${text} …` : t("miniGame.lumiStopped");
    else if (result.failed && !text) text = getMiniGameChatFallback(messageToSend);
    setChatHistory([...nextHistory, { role: "ai", text }]);
  };

  const handleInputKeyDown = (event) => {
    if (event.key !== "Enter" || !inputResolverRef.current) return;

    const value = currentInput;
    storyInputRef.current = value;
    appendTerminalLine(`${currentPrompt}${value}`);
    if (outputTargetRef.current === "story") {
      setProgramDialogue((prev) => prev ? { text: `${prev.text || ""}${currentPrompt}${value}\n` } : prev);
    }
    inputResolverRef.current(value);
    setInputResolver(null);
    setCurrentInput("");
    setCurrentPrompt("");
  };

  const handleDialogueChoice = async (choice) => {
    if (!currentSubtopic || !currentDialogue) return;

    if (isDialogueTyping) {
      setDisplayedDialogueText(currentDialogueText);
      return;
    }

    const targetSubtopicIndex = choice.next_dialogue_id
      ? subtopics.findIndex((subtopic) => (subtopic.dialogues || []).some(
        (dialogue) => String(dialogue.dialogue_id) === String(choice.next_dialogue_id)
      ))
      : -1;
    const targetDialogue = targetSubtopicIndex >= 0
      ? subtopics[targetSubtopicIndex].dialogues.find(
        (dialogue) => String(dialogue.dialogue_id) === String(choice.next_dialogue_id)
      )
      : null;
    const configuredBranchKey = choice.next_branch_key || choice.branch_key;
    const nextBranchKey = configuredBranchKey && configuredBranchKey !== "default"
      ? configuredBranchKey
      : targetDialogue?.branch_key || configuredBranchKey || selectedBranchKey || "default";
    const previousHistory = parseJsonArray(
      pendingChoice?.choice_history_json || currentProgress?.choice_history_json
    );
    const nextChoiceHistory = [
      ...previousHistory,
      {
        choice_id: choice.choice_id,
        dialogue_id: currentDialogue.dialogue_id,
        step_index: currentDialogue.step_index,
        choice_text: choice.choice_text,
        branch_key: nextBranchKey,
        ending_key: choice.ending_key || null,
      },
    ];
    const nextChoiceHistoryJson = JSON.stringify(nextChoiceHistory);
    const nextEndingKey = choice.ending_key || pendingChoice?.ending_key || currentProgress?.ending_key || null;

    setPendingChoicesBySubtopic((prev) => ({
      ...prev,
      [currentSubtopic.exercise_id]: {
        branch_key: nextBranchKey,
        choice_history_json: nextChoiceHistoryJson,
        ending_key: nextEndingKey,
      },
    }));
    setProgressBySubtopic((prev) => ({
      ...prev,
      [currentSubtopic.exercise_id]: {
        ...(prev[currentSubtopic.exercise_id] || {}),
        exercise_id: currentSubtopic.exercise_id,
        selected_branch_key: nextBranchKey,
        choice_history_json: nextChoiceHistoryJson,
        ending_key: nextEndingKey,
        last_terminal_input: choice.choice_text,
        last_terminal_reply: choice.feedback_text || null,
      },
    }));

    if (targetSubtopicIndex >= 0 && targetSubtopicIndex !== currentSubtopicIndex) {
      targetDialogueNavigationRef.current = {
        dialogueId: String(choice.next_dialogue_id),
        branchKey: nextBranchKey,
      };
      setIsDoneSubmitted(false);
      setCurrentSubtopicIndex(targetSubtopicIndex);
      return;
    }

    setSelectedBranchKey(nextBranchKey);
    const nextDialogues = getVisibleDialogues(
      currentSubtopic.dialogues || [],
      isDoneSubmitted,
      nextBranchKey
    );
    const explicitNextIndex = nextDialogues.findIndex(
      (dialogue) =>
        choice.next_dialogue_id
          ? String(dialogue.dialogue_id) === String(choice.next_dialogue_id)
          : dialogue.dialogue_phase === choice.next_dialogue_phase
            && Number(dialogue.step_index) === Number(choice.next_step_index)
    );
    const branchStartIndex = nextDialogues.findIndex(
      (dialogue) =>
        (dialogue.branch_key || "default") === nextBranchKey
        && dialogue.dialogue_id !== currentDialogue.dialogue_id
    );

    setDialogueIndex(
      explicitNextIndex >= 0
        ? explicitNextIndex
        : branchStartIndex >= 0
          ? branchStartIndex
          : Math.min(dialogueIndex + 1, Math.max(nextDialogues.length - 1, 0))
    );
  };

  // เพิ่มเข้าไปในรายการ useState ของคุณ
const handleSubmit = async () => {
  if (!currentSubtopic || isSubmitting || isRunning || !canSubmit) return;

  setIsSubmitting(true);
  setProgramDialogue(null);

  const validationErrors = validateCode();
  if (validationErrors.length > 0) {
    const message = validationErrors.map((item) => `Error: ${item}`).join("\n");
    setProgramDialogue({ text: message });
    validationErrors.forEach((item) => appendTerminalLine(`Error: ${item}`));
    setIsSubmitting(false);
    return;
  }

  const storyRun = await runCodeInStory();
  if (!storyRun.ok) {
    setIsSubmitting(false);
    return;
  }

  const output = storyRun.output || t("miniGame.noOutput");
  const currentExerciseId = currentSubtopic?.exercise_id || currentSubtopic?.id;
  const currentUserId = user?.user_id || user?.id || 1;
  setProgramDialogue({
    type: "grading-status",
    text: output,
  });

  try {
    const response = await fetch(`${API_BASE}/api/mini-game/modules/${moduleId}/progress`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-pyarena-request": "1" },
      body: JSON.stringify({
        mini_game_module_id: currentExerciseId,
        exercise_id: currentExerciseId,
        user_id: currentUserId,
        submitted_code: code,
        story_input: storyInputRef.current,
      }),
    });

    const result = await response.json();
    if (!response.ok) {
      throw new Error([result?.error || t("miniGame.saveFailed"), result?.hint].filter(Boolean).join(' — '));
    }

    const nextBranchKey = result.selected_branch_key || "default";
    setSelectedBranchKey(nextBranchKey);
    const explicitNextSubtopicIndex = getSubtopicIndexForBranch(nextBranchKey);
    const completedDialogues = getVisibleDialogues(
      currentSubtopic?.dialogues || [],
      true,
      nextBranchKey
    );
    let choiceDialogueIndex = completedDialogues.findIndex(
      (dialogue) => String(dialogue.dialogue_id) === String(currentDialogue?.dialogue_id)
        && getDialogueChoices(currentSubtopic, dialogue).length > 0
    );
    if (choiceDialogueIndex < 0) {
      choiceDialogueIndex = completedDialogues.findIndex(
        (dialogue) => getDialogueChoices(currentSubtopic, dialogue).length > 0
      );
    }
    if (choiceDialogueIndex >= 0) {
      const choiceDialogue = completedDialogues[choiceDialogueIndex];
      if (choiceDialogueIndex !== dialogueIndex) {
        skipDialogueTypingRef.current = true;
      } else {
        window.clearInterval(dialogueTypingTimerRef.current);
        dialogueTypingTimerRef.current = null;
        dialogueAudioRef.current?.pause();
        if (dialogueAudioRef.current) dialogueAudioRef.current.currentTime = 0;
        setDisplayedDialogueText(dialogueText(choiceDialogue, lang));
      }
    }
    setProgramDialogue({
      type: "submission-result",
      text: output,
    });
    if (choiceDialogueIndex >= 0) {
      setDialogueIndex(choiceDialogueIndex);
    }
    const endSubtopicIndex = subtopics.findIndex(
      (subtopic) => String(subtopic.exercise_order ?? "") === "end"
    );
    const sequentialNextSubtopicIndex = currentSubtopicIndex + 1 < subtopics.length
      ? currentSubtopicIndex + 1
      : -1;
    const nextSubtopicIndex = explicitNextSubtopicIndex >= 0
      ? explicitNextSubtopicIndex
      : moduleHasDialogueChoices
        ? choiceDialogueIndex < 0
          ? endSubtopicIndex >= 0 ? endSubtopicIndex : sequentialNextSubtopicIndex
          : -1
        : sequentialNextSubtopicIndex;
    setSubmittedNextSubtopicIndex(nextSubtopicIndex);
    appendTerminalLine(t("miniGame.passBranch", { branch: nextBranchKey }));
    setIsDoneSubmitted(true);

    if (result?.user) {
      localStorage.setItem("user", JSON.stringify({ ...user, ...result.user }));
      onUserRefresh?.({ ...user, ...result.user });
    }

    setTerminalLines((prev) => [
      ...prev,
      t("miniGame.correct"),
      currentSubtopic.success_message || t("miniGame.subtopicDone"),
    ]);

    setProgressBySubtopic((prev) => ({
      ...prev,
      [currentSubtopic.exercise_id]: {
        ...(prev[currentSubtopic.exercise_id] || {}),
        exercise_id: currentSubtopic.exercise_id,
        submitted_code: code,
        is_completed: 1,
        completed_this_run: 1,
        selected_branch_key: nextBranchKey,
        last_output: output,
        choice_history_json: pendingChoice?.choice_history_json || currentProgress?.choice_history_json || null,
        ending_key: pendingChoice?.ending_key || currentProgress?.ending_key || null,
      },
    }));

    // ระบบจะอัปเดต State ทำให้ปุ่ม "Next" ปรากฏขึ้นมาโดยอัตโนมัติ 
    // โดยไม่ต้องใช้ setTimeout เพื่อข้ามฉากเองครับ

// ในฟังก์ชัน handleSubmit ของคุณ
if (result?.is_module_completed) {
  // สั่งให้แสดงทันทีที่ API คอนเฟิร์มว่าจบโมดูล
  triggerCelebration(); 
  
  setRewardModal({
    xp: result?.xp_reward ?? moduleData.reward_xp ?? 0,
    currency: result?.currency_reward ?? moduleData.reward_coins ?? 0,
  });
}
  } catch (submitError) {
    setProgramDialogue({
      type: "submission-error",
      text: submitError.message,
    });
    setTerminalLines((prev) => [...prev, `Error: ${submitError.message}`]);
    // ในกรณีที่ error ก็จะหยุดอยู่ที่หน้านี้เพื่อให้ผู้เล่นแก้ไข ไม่มีการข้ามฉากอัตโนมัติเช่นกัน[cite: 1]
  } finally {
    setIsSubmitting(false);
  }
};

  if (loading && isValidModuleId) {
    return (
      <div className="min-h-[70vh] px-4 py-8">
        <SkeletonLoading variant="workspace" label={t("miniGame.loadingLabel")} className="mx-auto max-w-6xl" />
      </div>
    );
  }

  if (lessonLock) {
    return <LessonLocked lock={lessonLock} onBack={() => onNavigate?.("learn")} />;
  }

  if (error || !moduleData) {
    return (
      <div className="mx-auto max-w-3xl rounded-3xl bg-white/90 p-10 text-center shadow-sm">
        <h2 className="text-2xl font-bold text-slate-900">{t("miniGame.loadErrorTitle")}</h2>
        <p className="mt-3 text-slate-600">{authMessage(t, error) || t("miniGame.moduleNotFound")}</p>
      </div>
    );
  }

  return (
    <div className="mx-auto flex h-full max-w-[1520px] flex-col p-3 font-sans relative">
      <div className="mb-2 flex items-center justify-between rounded-xl border-b bg-white px-4 py-2 shadow-sm">
        <div className="relative flex items-center gap-2">
          <button
            onClick={() => onNavigate?.("lesson", moduleId)}
            className="flex items-center text-sm font-bold text-slate-500 transition-colors hover:text-indigo-600"
          >
            <ArrowLeft size={16} className="mr-2" /> {t("miniGame.back")}
          </button>
          <button
            type="button"
            onClick={() => setIsMapOpen(true)}
            className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-600 transition-all hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-600 active:scale-95"
            title={t("miniGame.storyMapTitle")}
          >
            <MapPinned size={14} />
            {t("miniGame.storyMap")}
          </button>
          <button
            type="button"
            onClick={() => setIsAiOpen((value) => !value)}
            className={`flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-bold transition-all active:scale-95 ${
              isAiOpen
                ? "border-indigo-200 bg-indigo-600 text-white shadow-md shadow-indigo-100"
                : "border-slate-200 bg-white text-indigo-600 hover:bg-indigo-50"
            }`}
            title={t("miniGame.askLumiTitle")}
          >
            <MessageSquareCode size={14} />
            {t("miniGame.lumiChat")}
          </button>

          {isAiOpen ? (
            <div className="absolute left-0 top-11 z-50 flex h-[460px] w-[min(390px,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
              <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
                <div className="flex items-center gap-2">
                  <div className="flex h-8 w-8 items-center justify-center rounded-full bg-indigo-50 text-indigo-600">
                    <MessageSquareCode size={16} />
                  </div>
                  <div>
                    <p className="text-sm font-black text-slate-900">{t("miniGame.assistantName")}</p>
                    <p className="text-label font-bold uppercase tracking-wide text-slate-400">{t("miniGame.assistantSub")}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsAiOpen(false)}
                  className="rounded-lg p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
                  title={t("miniGame.closeChat")}
                >
                  <X size={18} />
                </button>
              </div>

              <div className="flex-1 space-y-3 overflow-y-auto bg-slate-50/70 p-4">
                {chatHistory.map((message, index) => (
                  <div
                    key={`${message.role}-${index}`}
                    className={`flex gap-2 ${message.role === "ai" ? "" : "justify-end"}`}
                  >
                    {message.role === "ai" ? (
                      <div className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white text-indigo-600 shadow-sm">
                        <MessageSquareCode size={15} />
                      </div>
                    ) : null}
                    <div
                      className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 text-sm leading-6 whitespace-pre-wrap ${
                        message.role === "ai"
                          ? "rounded-tl-sm bg-white text-slate-700 shadow-sm"
                          : "rounded-tr-sm bg-indigo-600 text-white"
                      }`}
                    >
                      {message.text}
                    </div>
                  </div>
                ))}
                <div ref={chatEndRef} />
              </div>

              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  sendAiMessage();
                }}
                className="border-t border-slate-200 bg-white p-3"
              >
                <div className="relative">
                  <input
                    value={chatInput}
                    onChange={(event) => setChatInput(event.target.value)}
                    placeholder={t("miniGame.chatPlaceholder")}
                    disabled={isAiResponding}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-3 pr-10 text-sm text-slate-900 outline-none transition-colors focus:border-indigo-500"
                  />
                  {isAiResponding ? (
                    <button
                      type="button"
                      onClick={lumi.stop}
                      aria-label={t("miniGame.stopAnswerAria")}
                      title={t("miniGame.stopAnswer")}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-indigo-600 transition-colors hover:bg-indigo-50"
                    >
                      <Square size={16} />
                    </button>
                  ) : (
                    <button
                      type="submit"
                      disabled={!chatInput.trim()}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-indigo-600 transition-colors hover:bg-indigo-50 disabled:opacity-40"
                      title={t("miniGame.sendMessage")}
                      aria-label={t("miniGame.sendMessageAria")}
                    >
                      <Send size={18} />
                    </button>
                  )}
                </div>
              </form>
            </div>
          ) : null}
        </div>
      </div>

      {isMapOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="conversation-map-title"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setIsMapOpen(false);
          }}
        >
          <div className="flex max-h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-3xl border border-white/70 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-4 sm:px-7">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-indigo-100 text-indigo-600">
                  <MapPinned size={20} />
                </div>
                <div>
                  <h2 id="conversation-map-title" className="text-lg font-black text-slate-900">{t("miniGame.mapTitle")}</h2>
                  <p className="text-xs font-medium text-slate-500">{t("miniGame.mapPath")}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsMapOpen(false)}
                className="rounded-xl p-2 text-slate-400 transition-colors hover:bg-white hover:text-slate-700"
                title={t("miniGame.closeMap")}
                aria-label={t("miniGame.closeMap")}
              >
                <X size={20} />
              </button>
            </div>

            <div className="min-h-0 overflow-y-auto bg-slate-50/70 p-5 sm:p-7">
              <div className="mb-5 flex flex-wrap items-center gap-3 text-label font-bold text-slate-500">
                <span className="text-indigo-600">{t("miniGame.legendHere")}</span>
                <span className="text-emerald-600">{t("miniGame.legendDone")}</span>
                <span className="text-slate-400">{t("miniGame.legendLocked")}</span>
              </div>

              <div className="overflow-x-auto pb-4">
                <div className="relative min-w-max" style={{ height: `${Math.max(conversationLayers.reduce((height, layer) => Math.max(height, layer.length * 150), 300), 300)}px`, width: `${conversationLayers.length * 280}px` }}>
                  <svg className="pointer-events-none absolute inset-0 h-full w-full overflow-visible" aria-hidden="true">
                    {conversationLayers.flatMap((layer, layerIndex) => layer.flatMap((node, nodeIndex) => {
                      if (layerIndex >= conversationLayers.length - 1) return [];
                      const nextLayer = conversationLayers[layerIndex + 1];
                      const sourceY = (Math.max(conversationLayers[layerIndex].length * 150, 300) - layer.length * 150) / 2 + nodeIndex * 150 + 56;
                      return node.children.map((childIndex) => {
                        const childNodeIndex = nextLayer.findIndex((child) => child.index === childIndex);
                        if (childNodeIndex < 0) return null;
                        const targetY = (Math.max(nextLayer.length * 150, 300) - nextLayer.length * 150) / 2 + childNodeIndex * 150 + 56;
                        return <path key={`${node.index}-${childIndex}`} d={`M ${layerIndex * 280 + 190} ${sourceY} C ${layerIndex * 280 + 235} ${sourceY}, ${(layerIndex + 1) * 280 - 45} ${targetY}, ${(layerIndex + 1) * 280} ${targetY}`} fill="none" stroke="#cbd5e1" strokeWidth="3" />;
                      });
                    }))}
                  </svg>

                  {conversationLayers.map((layer, layerIndex) => (
                    <div key={`layer-${layerIndex}`} className="absolute flex w-[220px] flex-col gap-6" style={{ left: `${layerIndex * 280}px`, top: `${(Math.max(layer.length * 150, 300) - layer.length * 150) / 2}px` }}>
                      {layer.map((node) => {
                        const isLocked = !node.isCompleted && !node.isCurrent && !node.isEnd;
                        return (
                          <div key={node.subtopic.exercise_id ?? node.index} className="relative flex h-[112px] w-[190px] flex-col justify-between rounded-2xl border p-3 shadow-sm transition-colors">
                            <div className={`absolute inset-0 -z-10 rounded-2xl ${node.isCurrent ? "border border-indigo-300 bg-indigo-50 shadow-lg shadow-indigo-100" : node.isCompleted ? "border border-emerald-200 bg-emerald-50/80" : "border border-slate-200 bg-white"}`} />
                            <>
                              <div className="flex items-start justify-between gap-2">
                                <span className="text-label font-black tracking-widest text-slate-400">#{node.index + 1}</span>
  <div className="flex items-center gap-1">
    {isLocked ? <Lock size={12} className="text-slate-300" aria-label={t("miniGame.lockedStage")} /> : null}
    {node.isCurrent ? <span className="rounded-lg bg-indigo-600 px-2 py-1 text-label font-black text-white">{t("miniGame.badgeHere")}</span> : null}
    {node.isCompleted ? <span className="rounded-lg bg-emerald-600 px-2 py-1 text-label font-black text-white">{t("miniGame.badgeDone")}</span> : null}
  </div>
</div>
                              <div className="flex min-h-0 flex-1 items-center justify-center text-center">
                                <h3 className="line-clamp-2 text-xs font-black leading-4 text-slate-800">{node.title || t("miniGame.stageFallback")}</h3>
                              </div>
                            </>
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      <div className="flex flex-1 overflow-hidden rounded-[22px] border border-slate-200 bg-white shadow-xl">
        <div className="grid flex-1 grid-cols-1 lg:grid-cols-[320px_1fr]">
          {String(currentSubtopic?.exercise_order) !== "end" && (
            <div className="max-h-40 shrink-0 overflow-y-auto border-b border-indigo-100 bg-indigo-50/70 p-4 lg:hidden">
              <p className="text-label font-black uppercase tracking-widest text-indigo-600">
                {t("miniGame.currentTask")}
              </p>
              <h2 className="mt-1 text-base font-black text-slate-900">
                {currentMissionCopy.title || moduleData.title}
              </h2>
              <p className="mt-2 whitespace-pre-line text-sm leading-5 text-slate-700">
                {currentMissionCopy.hint || t("miniGame.defaultHint")}
              </p>
            </div>
          )}
          <aside className="hidden border-r bg-slate-50/50 p-6 lg:block">
            <span className="text-label font-black uppercase tracking-widest text-indigo-600">
              {t("miniGame.currentStage")}
            </span>
            <h1 className="mt-2 text-2xl font-black text-slate-900 italic underline decoration-indigo-200">
              {currentMissionCopy.title || moduleData.title}
            </h1>
{String(currentSubtopic?.exercise_order) !== "end" && (
    <>
      <div className="mt-8 rounded-2xl border border-indigo-100 bg-white p-5 shadow-sm">
        <p className="text-label font-bold uppercase tracking-wider text-indigo-400">{t("miniGame.hint")}</p>
        <p className="mt-2 text-sm font-medium text-slate-600">
          {currentMissionCopy.hint || t("miniGame.defaultHint")}
        </p>
      </div>

      {isCurrentSubtopicCompleted ? (
        <div className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3">
          <p className="text-label font-black uppercase tracking-wider text-emerald-500">{t("miniGame.passed")}</p>
          <div className="mt-3 flex gap-3">
            <div className="flex-1 rounded-xl bg-amber-50 border border-amber-100 px-3 py-2 text-center">
              <p className="text-label font-bold uppercase text-amber-400">{t("miniGame.xpEarned")}</p>
              <p className="text-base font-black text-amber-600">+{currentProgress?.xp_reward ?? currentSubtopic?.reward_xp ?? 0}</p>
            </div>
            <div className="flex-1 rounded-xl bg-emerald-50 border border-emerald-100 px-3 py-2 text-center">
              <p className="text-label font-bold uppercase text-emerald-400">{t("miniGame.coinsEarned")}</p>
              <p className="text-base font-black text-emerald-600">+{currentProgress?.currency_reward ?? currentSubtopic?.reward_coins ?? 0}</p>
            </div>
          </div>
        </div>
      ) : (
        <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
          <p className="text-label font-black uppercase tracking-wider text-slate-400">{t("miniGame.notPassed")}</p>
          <div className="mt-3 flex gap-3">
            <div className="flex-1 rounded-xl bg-amber-50 border border-amber-100 px-3 py-2 text-center">
              <p className="text-label font-bold uppercase text-amber-400">XP</p>
              <p className="text-base font-black text-amber-500">{currentSubtopic?.reward_xp ?? 0}</p>
            </div>
            <div className="flex-1 rounded-xl bg-slate-100 border border-slate-200 px-3 py-2 text-center">
              <p className="text-label font-bold uppercase text-slate-400">{t("miniGame.coins")}</p>
              <p className="text-base font-black text-slate-500">{currentSubtopic?.reward_coins ?? 0}</p>
            </div>
          </div>
        </div>
      )}
    </>
  )}
          </aside>

          <section className="relative flex flex-col overflow-hidden bg-white">
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex items-center justify-between border-b bg-slate-50 px-6 py-2">
                <div className="flex gap-2">
                  {["main.py", ...Object.keys(fileContents)].map((fileName) => (
                    <button
                      key={fileName}
                      onClick={() => setActiveFile(fileName)}
                      className={`rounded-lg px-3 py-1 font-mono text-label font-bold uppercase tracking-widest transition-colors ${
                        activeFile === fileName
                          ? "bg-indigo-600 text-white"
                          : "border border-slate-200 bg-white text-slate-500 hover:bg-slate-50"
                      }`}
                    >
                      {fileName}
                    </button>
                  ))}
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={handleRunOnly}
                    data-tour="mini-game-run"
                    disabled={isRunning || isDoneSubmitted}
                    className="flex items-center gap-2 rounded-xl border bg-white px-4 py-1.5 text-xs font-bold text-slate-600 transition-all hover:bg-slate-50 active:scale-95 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <Play size={12} className="text-emerald-500" />
                    {t("miniGame.run")}
                  </button>
<button
  onClick={handleSubmit}
  data-tour="mini-game-submit"
  disabled={
    isSubmitting || 
    isRunning || 
    isDoneSubmitted ||
    !canSubmit || 
    String(currentSubtopic.exercise_order) === "end" // <--- เพิ่มเงื่อนไขนี้
  }
  title={
    String(currentSubtopic.exercise_order) === "end"
      ? t("miniGame.submitTitleEnd")
      : isCurrentSubtopicCompleted
        ? t("miniGame.submitTitleDone")
        : isDoneSubmitted
          ? t("miniGame.submitTitleNext")
        : !canSubmit
          ? t("miniGame.submitTitleLocked")
          : t("miniGame.submitTitleReady")
  }
  className="flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-1.5 text-xs font-bold text-white shadow-md transition-all hover:bg-indigo-700 active:scale-95 disabled:cursor-not-allowed disabled:opacity-60"
>
  <CheckCircle2 size={12} />
  {isCurrentSubtopicCompleted ? t("miniGame.submitAgain") : t("miniGame.submit")}
</button>
                </div>
              </div>
              <div data-tour="mini-game-editor" className="h-full">
              <Editor
                height="100%"
                defaultLanguage="python"
                theme="light"
                value={activeFile === "main.py" ? code : (fileContents[activeFile] || "")}
                onChange={(value) => {
                  if (isDoneSubmitted) return;
                  if (activeFile === "main.py") {
                    setCode(value || "");
                  } else {
                    setFileContents((prev) => ({ ...prev, [activeFile]: value || "" }));
                  }
                }}
                options={{
                  fontSize: 16,
                  fontFamily: EDITOR_FONT_FAMILY,
                  minimap: { enabled: false },
                  readOnly: isDoneSubmitted,
                }}
              />
              </div>
            </div>

            <div className="relative flex h-[360px] flex-col justify-end overflow-hidden border-t border-slate-100 bg-slate-900 p-10">
              {!showTerminal ? (
                <>
                  <img
                    src={sceneBackgroundUrl}
                    alt={t("miniGame.sceneAlt")}
                    className="absolute inset-0 h-full w-full object-cover"
                    onError={(event) => {
                      if (!event.currentTarget.dataset.fallback) {
                        event.currentTarget.dataset.fallback = "1";
                        event.currentTarget.src = "/data_MiNiGame/cat.jpg";
                      }
                    }}
                  />
                  <div className="absolute inset-0 bg-gradient-to-b from-white/5 via-slate-900/5 to-slate-950/35" />
                </>
              ) : null}

              <div className="absolute left-8 top-6 z-30">
                <button
                  onClick={handleViewToggle}
                  className={`flex items-center gap-2 rounded-full px-5 py-2 text-label font-black uppercase shadow-md transition-all ${
                    showTerminal
                      ? "bg-slate-900 text-white"
                      : "border border-indigo-100 bg-white text-indigo-600"
                  }`}
                >
                  {showTerminal ? <MessageSquareCode size={14} /> : <TerminalIcon size={14} />}
                  {showTerminal ? t("miniGame.storyMode") : t("miniGame.viewTerminal")}
                </button>
              </div>

              {showTerminal ? (
                <div className="h-full w-full pt-16">
                  <div className="flex h-full flex-col bg-[#070d18]">
                    <div className="flex items-center gap-2 border-b border-gray-800/50 bg-gray-900/30 px-4 py-1.5">
                      <TerminalIcon size={12} className="text-gray-500" />
                      <span className="text-label font-bold uppercase tracking-widest text-gray-500">
                        {t("miniGame.terminal")}
                      </span>
                    </div>
                    

                    <div ref={terminalRef} className="flex-1 overflow-y-auto p-4 font-mono text-sm">
                      {terminalLines.length === 0 ? (
                        <p className="text-gray-500">{t("miniGame.emptyTerminal")}</p>
                      ) : (
                        terminalLines.map((line, index) => (
                          <div
                            key={`${line}-${index}`}
                            className={`mb-0.5 leading-snug ${getTerminalLineClassName(line)}`}
                          >
                            {line}
                          </div>
                        ))
                      )}
                      {isWaitingInput ? (
                        <div className="mt-1 flex items-center text-blue-300">
                          <span>{currentPrompt}</span>
                          <input
                            autoFocus
                            value={currentInput}
                            onChange={(event) => setCurrentInput(event.target.value)}
                            onKeyDown={handleInputKeyDown}
                            className="min-w-0 flex-1 bg-transparent text-white outline-none"
                          />
                        </div>
                      ) : null}
                    </div>
                  </div>
                </div>
              ) : (
<div className="relative z-20 flex w-full items-end gap-6 rounded-3xl border border-white/70 bg-white/95 p-4 shadow-xl backdrop-blur-sm">
  
  {/* ส่วนเนื้อหาข้อความ */}
  <div className="flex-1 space-y-4">
    {!isProgramDialogue && (
      <div className="absolute -top-3 left-8 rounded-lg bg-pink-500 px-4 py-1 text-label font-black uppercase tracking-widest text-white shadow-md">
        {currentDialogue?.speaker === "user" ? t("miniGame.speakerYou") : currentDialogue?.speaker === "system" ? t("miniGame.speakerSystem") : "Lumi"}
      </div>
    )}

    <div className="min-h-[80px] whitespace-pre-line text-xl font-medium leading-relaxed text-slate-700">
      {isProgramDialogue ? currentDialogueText : displayedDialogueText}
      {(isDialogueTyping || isRunning) && (
        <span className="animate-pulse text-indigo-500 ml-1">|</span>
      )}
    </div>

    {/* Input Section */}
    {isWaitingInput && !showTerminal && (
      <div className="flex items-center gap-2 rounded-2xl border border-indigo-100 bg-slate-50 px-6 py-3 text-base text-slate-800">
        <span className="font-bold text-indigo-600">{currentPrompt}</span>
        <input
          autoFocus
          value={currentInput}
          onChange={(e) => setCurrentInput(e.target.value)}
          onKeyDown={handleInputKeyDown}
          className="min-w-0 flex-1 bg-transparent font-mono outline-none"
        />
      </div>
    )}

    {/* Choices Section */}
    {(!isDialogueTyping || canShowCurrentDialogueChoices)
      && currentDialogueChoices.length > 0
      && canShowCurrentDialogueChoices
      && (currentDialogue?.dialogue_phase !== "post_submit" || isCurrentSubtopicCompleted)
      && (
      <div className="grid gap-2 sm:grid-cols-2">
        {currentDialogueChoices.map((choice) => (
          <button
            key={choice.choice_id}
            onClick={() => handleDialogueChoice(choice)}
            className="rounded-xl border border-indigo-100 bg-indigo-50 px-6 py-2 text-left text-sm font-bold text-indigo-700 transition-all hover:bg-indigo-100 active:scale-[0.98]"
          >
            {choiceText(choice, lang)}
          </button>
        ))}
      </div>
    )}

    {/* ส่วนปุ่ม Action */}
    <div className="flex gap-3">
      {programDialogue?.type === "grading-status" ? (
        <span className="self-center text-xs font-medium text-slate-500">
          {t("miniGame.grading")}
        </span>
      ) : programDialogue?.type === "submission-result" ? (
        <span className="self-center text-xs font-medium text-slate-500">
          {t("miniGame.spaceNextDialogue")}
        </span>
      ) : !isProgramDialogue && currentDialogueChoices.length === 0 ? (
        <span className="self-center text-xs font-medium text-slate-500">
          {dialogueIndex < dialogues.length - 1
            ? isDialogueTyping ? t("miniGame.spaceShowFull") : t("miniGame.spaceNextDialogue")
            : isDoneSubmitted && submittedNextSubtopicIndex >= 0
              ? t("miniGame.spaceNextStage")
              : null}
        </span>
      ) : null}

    </div>
  </div>

  {/* ส่วนรูป NPC */}
  {!isProgramDialogue && currentDialogue && currentDialogue.speaker !== "user" && currentDialogue.speaker !== "system" && (
    <div className="hidden h-[140px] w-[140px] flex-shrink-0 lg:flex items-end justify-center">
      <img
        src={getNpcAvatarSrc(currentDialogue)}
        className="h-full w-full object-contain object-bottom"
        alt={t("miniGame.npcAlt")}
      />
    </div>
  )}
</div>
              )}
            </div>
          </section>
        </div>
      </div>

      {miniGameTutorial ? (
        <>
          <WebTutorialModal
            onOpen={openGuide}
            tutorial={miniGameTutorial}
            isOpen={showTutorial}
            onClose={() => setShowTutorial(false)}
            onComplete={() => setShowTutorial(false)}
          />
        </>
      ) : null}

      {rewardModal ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-md">
          <div className="w-full max-w-sm scale-110 rounded-[40px] bg-white p-10 text-center shadow-2xl">
            <Trophy size={48} className="mx-auto mb-4 text-amber-500" />
            <h2 className="text-3xl font-black italic text-slate-900">{t("miniGame.missionClear")}</h2>
            <div className="my-8 flex gap-4">
              <div className="flex-1 rounded-3xl border border-amber-100 bg-amber-50 p-5">
                <p className="text-label font-bold uppercase text-amber-400">XP</p>
                <p className="text-2xl font-black text-amber-600">+{rewardModal.xp}</p>
              </div>
              <div className="flex-1 rounded-3xl border border-emerald-100 bg-emerald-50 p-5">
                <p className="text-label font-bold uppercase text-emerald-400">{t("miniGame.coins")}</p>
                <p className="text-2xl font-black text-emerald-600">+{rewardModal.currency}</p>
              </div>
            </div>
            <button
              onClick={() => setRewardModal(null)}
              className="w-full rounded-2xl bg-indigo-600 py-4 font-bold text-white shadow-lg shadow-indigo-200"
            >
              {t("miniGame.continue")}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
