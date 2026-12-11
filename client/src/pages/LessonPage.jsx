import React, { useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { ChevronLeft, ChevronRight, Play, Square } from "lucide-react";
import { useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  choiceText,
  contentDescription,
  contentTitle,
  questionText,
  slideContent,
  slideTitle as contentSlideTitle,
} from "../utils/contentText";
import usePyodide from "../hooks/usePyodide";
import friendlyPyError from "../utils/friendlyPyError";
import { sanitizePyErrorText } from "../utils/sanitizePyErrorText.js";
import InlineMarkdown from "../components/learning/InlineMarkdown";
import { authMessage } from "../auth/session.js";
import { API_BASE, assetUrl } from '../config/api.js';
import { splitCodeSlide } from '../utils/codeSlide.js';
import WebTutorialModal from "../components/WebTutorialModal";
import { getWebTutorial } from "../data/webTutorials";
import SkeletonLoading from "../components/ui/Skeleton";
import SlideImage from "../components/learning/SlideImage";
import LessonLocked from "../components/learning/LessonLocked";
import { readLessonLock } from "../utils/lessonLock.js";
import { InputPrompt } from "../components/workbench/OutputPanel.jsx";

const Motion = motion;


const buildSlideCodeKey = (slide, index) =>
  `${slide?.title || "slide"}-${slide?.src || "no-src"}-${index}`;

// Quiz slides carry titleKey; lesson slides carry the title from the database.
// The language is chosen here, at render time, so switching updates the slide
// without reloading it. `title` stays the Thai text: it also keys the editable code.
const slideTitle = (t, slide, lang) =>
  slide?.titleKey ? t(slide.titleKey) : contentSlideTitle(slide, lang);

const errorTextOf = (body) => {
  if (!body) return "";
  try {
    const parsed = JSON.parse(body);
    return typeof parsed?.error === "string" ? parsed.error : "";
  } catch {
    return body.trim().startsWith("<") ? "" : body;
  }
};

export default function LessonPage({
  onNavigate,
  lessonId,
  moduleData,
  module,
  user,
}) {
  const params = useParams();
  const { t, i18n } = useTranslation();
  const resolvedLessonId = lessonId ?? params.lessonId;
  lessonId = resolvedLessonId;
  const lessonSource = moduleData ?? module;
  const lessonInfo = lessonSource?.lessons?.find(
    (item) => String(item.lesson_id ?? item.id) === String(resolvedLessonId)
  );
  const [lessonDetails, setLessonDetails] = useState(null);
  const displayedLesson = lessonDetails || lessonInfo;
  // English title and description when the lesson has them, Thai otherwise
  // (fix list item 16.10). The slides themselves are still Thai-only.
  const lessonWord = t("lesson.word");
  const lessonTitle = contentTitle(i18n.language, displayedLesson);
  const lessonDescription = contentDescription(i18n.language, displayedLesson);
  const lessonFullTitle = displayedLesson
    ? `${lessonWord} ${displayedLesson.order_index ?? lessonId} ${lessonTitle}`
    : `${lessonWord} ${lessonId}`;

  const [slides, setSlides] = useState([]);
  const [currentSlide, setCurrentSlide] = useState(0);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState("");
  // Set when the server says this lesson is still locked (LessonLocked.jsx).
  const [lessonLock, setLessonLock] = useState(null);
  const [isRunning, setIsRunning] = useState(false);
  const [terminalOutput, setTerminalOutput] = useState([]);
  const [currentInput, setCurrentInput] = useState("");
  const [currentPrompt, setCurrentPrompt] = useState("");
  const [isWaitingInput, setIsWaitingInput] = useState(false);
  const inputResolverRef = useRef(null);
  const activeLessonRunRef = useRef(false);
  const [answersByQuiz, setAnswersByQuiz] = useState({ pre: {}, post: {} });
  const [scores, setScores] = useState({ pre: null, post: null });
  const [quizMeta, setQuizMeta] = useState({ preTotal: 0, postTotal: 0 });
  const [quizLocked, setQuizLocked] = useState({ pre: false, post: false });
  const [completedQuizFromHistory, setCompletedQuizFromHistory] = useState({ pre: false, post: false });
  const [completedQuizResults, setCompletedQuizResults] = useState({ pre: null, post: null });
  const [quizErrors, setQuizErrors] = useState({});
  const [quizStatusMessage, setQuizStatusMessage] = useState("");
  const [showSummary, setShowSummary] = useState(false);
  const [showPostTestFailModal, setShowPostTestFailModal] = useState(false);
  const [showTutorial, setShowTutorial] = useState(false);
  const openGuide = () => setShowTutorial(true);
  const lessonTutorial = getWebTutorial("lesson-page");
  const [editableCodes, setEditableCodes] = useState({});
  const [filesBySlide, setFilesBySlide] = useState({});
  const [activeFiles, setActiveFiles] = useState({});
  const [savingQuiz, setSavingQuiz] = useState(false);
  const {
    status: pyodideStatus,
    runCode: runPythonCode,
    stopRun,
    clearOutput,
    setOnOutput,
  } = usePyodide();

  const slide = slides[currentSlide];
  const codeSlideKey = slide?.code
    ? buildSlideCodeKey(slide, currentSlide)
    : null;
  const codeLocale = i18n.language?.toLowerCase().startsWith("en") ? "en" : "th";
  // Keep learner edits shared across language switches. Only the untouched
  // starter files are selected from the active locale.
  const codeFilesKey = codeSlideKey;
  const activeCodeSlideRef = useRef(codeFilesKey);
  activeCodeSlideRef.current = codeFilesKey;
  // Code slides mix an explanation, the code and its printed output; only the
  // code goes into the editor and the runner (utils/codeSlide.js).
  const slideBody = slide ? slideContent(slide, i18n.language) : "";
  const codeParts = slide?.code ? splitCodeSlide(slideBody) : null;
  const starterFiles = slide?.files?.length
    ? codeLocale === "en" && slide.filesEn?.length ? slide.filesEn : slide.files
    : [{ name: "main.py", content: codeSlideKey ? editableCodes[codeSlideKey] ?? codeParts?.code ?? "" : "" }];
  const currentFiles = codeFilesKey ? filesBySlide[codeFilesKey] ?? starterFiles : [];
  const activeFile = codeFilesKey && currentFiles.some((file) => file.name === activeFiles[codeFilesKey])
    ? activeFiles[codeFilesKey]
    : currentFiles[0]?.name;
  const currentCode = currentFiles.find((file) => file.name === activeFile)?.content ?? "";
  const mainCode = currentFiles[0]?.content ?? "";
  const hiddenSystemMessages = ["pyodide.banner", "pyodide.loading", "pyodide.ready"]
    .flatMap((key) => ["th", "en"].map((language) => t(key, { lng: language })));
  const hiddenRunMessages = ["th", "en"].map((language) => t("pyodide.running", { lng: language }));
  const visibleTerminalOutput = terminalOutput.filter((entry) =>
    !(entry.type === "system" && hiddenSystemMessages.includes(entry.text))
    && !(entry.type === "command" && hiddenRunMessages.includes(entry.text))
  );

  const requestInputFromLearner = (promptText) => {
    setCurrentPrompt(promptText);
    setIsWaitingInput(true);
    return new Promise((resolve) => {
      inputResolverRef.current = resolve;
    });
  };

  const submitProgramInput = () => {
    const resolveInput = inputResolverRef.current;
    if (!resolveInput) return;
    setTerminalOutput((previous) => [
      ...previous,
      { type: "command", text: `${currentPrompt}${currentInput}` },
    ]);
    inputResolverRef.current = null;
    setCurrentPrompt("");
    setCurrentInput("");
    setIsWaitingInput(false);
    resolveInput(currentInput);
  };

  const stopCode = () => {
    if (!isRunning || !stopRun()) return;
    const resolveInput = inputResolverRef.current;
    inputResolverRef.current = null;
    resolveInput?.("");
    activeLessonRunRef.current = false;
    setCurrentInput("");
    setCurrentPrompt("");
    setIsWaitingInput(false);
    setIsRunning(false);
  };

  useEffect(() => {
    setOnOutput(setTerminalOutput);
    return () => setOnOutput(null);
  }, [setOnOutput]);

  useEffect(() => {
    if (activeLessonRunRef.current) {
      const resolveInput = inputResolverRef.current;
      inputResolverRef.current = null;
      resolveInput?.("");
      stopRun();
      activeLessonRunRef.current = false;
    }
    setTerminalOutput([]);
    clearOutput();
    setIsRunning(false);
    setCurrentInput("");
    setCurrentPrompt("");
    setIsWaitingInput(false);
  }, [codeFilesKey, clearOutput, stopRun]);

  useEffect(() => {
    setLessonDetails(null);
    setCurrentSlide(0);
    setAnswersByQuiz({ pre: {}, post: {} });
    setScores({ pre: null, post: null });
    setQuizMeta({ preTotal: 0, postTotal: 0 });
    setQuizLocked({ pre: false, post: false });
    setCompletedQuizFromHistory({ pre: false, post: false });
    setCompletedQuizResults({ pre: null, post: null });
    setQuizErrors({});
    setQuizStatusMessage("");
    setShowSummary(false);
    setShowPostTestFailModal(false);
    setTerminalOutput([]);
    setEditableCodes({});
    setFilesBySlide({});
    setActiveFiles({});
    setFetchError("");
    setSavingQuiz(false);
  }, [resolvedLessonId]);

  useEffect(() => {
    const controller = new AbortController();
    const options = { signal: controller.signal };
    const fetchLesson = async () => {
      if (!resolvedLessonId) {
        setSlides([]);
        setFetchError("i18n:lesson.missingId");
        setLoading(false);
        return;
      }

      try {
        setLoading(true);
        setFetchError("");
        setLessonLock(null);

        const quizResultsRequest = user?.user_id && !user?.isGuest
          ? fetch(`${API_BASE}/api/lessons/${resolvedLessonId}/quiz-results/${user.user_id}`, options).catch(() => null)
          : Promise.resolve(null);
        const [slidesRes, quizRes, detailsRes, quizResultsRes] = await Promise.all([
          fetch(`${API_BASE}/api/lessons/${resolvedLessonId}/slides`, options),
          fetch(`${API_BASE}/api/lessons/${resolvedLessonId}/quizzes`, options),
          fetch(`${API_BASE}/api/lessons/${resolvedLessonId}`, options),
          quizResultsRequest,
        ]);

        const lock = await readLessonLock(detailsRes);
        if (lock) {
          setSlides([]);
          setLessonLock(lock);
          return;
        }

        if (!slidesRes.ok || !quizRes.ok) {
          const [slidesText, quizText] = await Promise.all([
            slidesRes.text(),
            quizRes.text(),
          ]);
          // The server answers {"error": "..."}: show its message, not the
          // raw JSON (bug report L3).
          throw new Error(errorTextOf(slidesText) || errorTextOf(quizText) || "i18n:lesson.loadFailed");
        }

        const slidesData = await slidesRes.json();
        const rawQuizData = await quizRes.json();
        const quizResults = quizResultsRes?.ok ? await quizResultsRes.json().catch(() => []) : [];
        const resultsByType = Object.fromEntries(
          (Array.isArray(quizResults) ? quizResults : []).map((result) => [result.quiz_type, result])
        );
        if (detailsRes.ok) setLessonDetails(await detailsRes.json());
        const lessonSlides = Array.isArray(slidesData)
          ? slidesData.map((item) => ({
              title: item.title,
              title_en: item.slide_title_en ?? item.title_en,
              src: assetUrl(item.slide_src),
              content: item.slide_content,
              content_en: item.slide_content_en,
              code: item.slide_type === "code",
              files: Array.isArray(item.slide_files) ? item.slide_files : [],
              filesEn: Array.isArray(item.slide_files_en) ? item.slide_files_en : [],
              allowFileCreation: item.slide_type === "code" && item.allow_file_creation === true,
              video: item.slide_type === "video",
              quiz: false,
            }))
          : [];

        const quizSlides = (Array.isArray(rawQuizData) ? rawQuizData : []).map(
          (quiz) => ({
            titleKey: quiz.quiz_type === "pre" ? "lesson.preTest" : "lesson.postTest",
            quiz: true,
            quizId: quiz.quiz_type,
            questionIds: quiz.question_ids || (quiz.questions || []).map(question => question.question_id),
            questions: (quiz.questions || []).map((question) => ({
              // Both languages are kept and chosen at render. An answer is the
              // Thai `choice_text`, which is what the server grades against.
              question: question.question_text,
              question_en: question.question_text_en,
              choices: question.choices?.map((choice) => ({
                choice_text: choice.choice_text,
                choice_text_en: choice.choice_text_en,
              })) || [],
              type: question.question_type === "fill" ? "fill" : "choice",
            })),
          })
        );

        const preQuizData = (Array.isArray(rawQuizData) ? rawQuizData : []).find(
          (quiz) => quiz.quiz_type === "pre"
        );
        const postQuizData = (Array.isArray(rawQuizData) ? rawQuizData : []).find(
          (quiz) => quiz.quiz_type === "post"
        );
        const preResult = resultsByType.pre || null;
        const postResult = resultsByType.post || null;
        const postPassed = Boolean(postResult && Number(postResult.total_questions) > 0
          && Number(postResult.score) >= Math.ceil(Number(postResult.total_questions) * 0.6));
        setQuizMeta({
          preTotal: Number(preResult?.total_questions) || preQuizData?.questions?.length || 0,
          postTotal: Number(postResult?.total_questions) || postQuizData?.questions?.length || 0,
        });
        setScores({ pre: preResult ? Number(preResult.score) : null, post: postPassed ? Number(postResult.score) : null });
        setQuizLocked({ pre: Boolean(preResult), post: postPassed });
        setCompletedQuizFromHistory({ pre: Boolean(preResult), post: postPassed });
        setCompletedQuizResults({ pre: preResult, post: postPassed ? postResult : null });
        setAnswersByQuiz({ pre: {}, post: {} });
        setShowSummary(false);

        setSlides([
          ...quizSlides.filter((quiz) => quiz.quizId === "pre"),
          ...lessonSlides,
          ...quizSlides.filter((quiz) => quiz.quizId === "post"),
        ]);
      } catch (error) {
        if (controller.signal.aborted) return;
        console.error("Could not load the lesson:", error);
        setSlides([]);
        setFetchError(
          error instanceof Error
            ? error.message
            : "i18n:lesson.loadFailed"
        );
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };

    fetchLesson();
    return () => controller.abort();
  }, [resolvedLessonId, user?.user_id, user?.isGuest]);

  const runCode = () => {
    if (!codeFilesKey || !mainCode.trim() || pyodideStatus !== "ready") {
      return;
    }

    setIsRunning(true);
    activeLessonRunRef.current = true;
    clearOutput();

    const slideKey = codeFilesKey;
    const filesBeforeRun = currentFiles;
    const starterNames = new Set(starterFiles.map((file) => file.name));
    runPythonCode(mainCode, filesBeforeRun.map((file) => ({ ...file, type: "file" })), {
      interactive: true,
      mainFileName: filesBeforeRun[0]?.name || "main.py",
      onInput: requestInputFromLearner,
    })
      .then((result) => {
        if (result?.fsChanges && slideKey === activeCodeSlideRef.current) {
          const existingExtras = filesBeforeRun.filter((file) => !starterNames.has(file.name)).length;
          const createdFiles = (result.fsChanges.created || []).filter((file) => file.type === "file"
            && /^[A-Za-z0-9_-]+\.(py|txt|csv|json)$/i.test(file.name)
            && !filesBeforeRun.some((item) => item.name.toLowerCase() === file.name.toLowerCase()));
          const availableSlots = Math.max(0, 2 - existingExtras);
          if (slide.allowFileCreation && createdFiles.length > availableSlots) {
            setTerminalOutput((output) => [...output, { type: "hint", text: t("lesson.files.maxExtra") }]);
          }
          setFilesBySlide((previous) => {
            let next = [...(previous[slideKey] ?? filesBeforeRun)];
            const firstName = starterFiles[0]?.name;
            for (const file of createdFiles.slice(0, availableSlots)) {
              if (!next.some((item) => item.name.toLowerCase() === file.name.toLowerCase())) next.push({ name: file.name, content: file.content || "" });
            }
            for (const file of result.fsChanges.modified || []) {
              next = next.map((item) => item.name === file.name ? { ...item, content: file.content || "" } : item);
            }
            if (slide.allowFileCreation) {
              for (const name of result.fsChanges.deleted || []) {
                if (name !== firstName) next = next.filter((item) => item.name !== name);
              }
            }
            return { ...previous, [slideKey]: next };
          });
        }
        if (result && result.success === false && result.error && result.error !== "Timeout") {
          const cleanError = sanitizePyErrorText(result.error);
          const explained = friendlyPyError(cleanError || result.error, i18n.resolvedLanguage);

          if (explained.message) {
            setTerminalOutput((prev) => [
              ...prev,
              { type: "hint", text: explained.message },
            ]);
          } else if (cleanError) {
            setTerminalOutput((prev) => [
              ...prev,
              { type: "hint", text: cleanError },
            ]);
          }
        }
      })
      .finally(() => {
        activeLessonRunRef.current = false;
        setIsRunning(false);
        setIsWaitingInput(false);
        setCurrentPrompt("");
        inputResolverRef.current = null;
      });
  };

  const hasPrev = currentSlide > 0;
  const hasNext = currentSlide < slides.length - 1;
  const isQuiz = Boolean(slide?.quiz);
  const quizId = slide?.quizId;
  const isLocked = isQuiz ? quizLocked[quizId] : false;
  const answers = isQuiz ? answersByQuiz[quizId] || {} : {};

  const postQuiz = slides.find((item) => item.quizId === "post");
  const preTotal = quizMeta.preTotal;
  const postTotal = quizMeta.postTotal;
  const hasPostQuiz = postTotal > 0 || Boolean(postQuiz);
  const canGoNext = () => {
    if (!isQuiz) return true;

    const questionCount = Array.isArray(slide?.questions) ? slide.questions.length : 0;
    const answeredCount = Object.values(answers).filter(
      (value) => value !== null && value !== undefined && String(value).trim() !== ""
    ).length;

    return Boolean(quizLocked[quizId]) || (questionCount > 0 && answeredCount === questionCount);
  };

  const submitQuiz = async () => {
    if (!slide?.questions?.length) return;
    const errors = {};
    slide.questions.forEach((_, index) => {
      const userAnswer = answers[index];
      if (!userAnswer || String(userAnswer).trim() === "") {
        errors[index] = true;
      }
    });

    if (Object.keys(errors).length > 0) {
      setQuizErrors(errors);
      return;
    }

    setQuizErrors({});
    setQuizStatusMessage("");
    if (!user?.user_id || user?.isGuest) {
      setFetchError("i18n:lesson.signInToSubmit");
      return;
    }
    try {
      setSavingQuiz(true);
      const response = await fetch(
        `${API_BASE}/api/lessons/${resolvedLessonId}/quiz-results`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            user_id: user.user_id,
            quiz_type: quizId,
            question_ids: slide.questionIds,
            answers,
          }),
        }
      );

      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(payload?.error || "i18n:lesson.saveFailed");
      }
      const result = await response.json();
      if (quizId === "post" && !result.passed) {
        setScores((prev) => ({ ...prev, post: null }));
        setQuizLocked((prev) => ({ ...prev, post: false }));
        try {
          const nextResponse = await fetch(`${API_BASE}/api/lessons/${resolvedLessonId}/quizzes`);
          if (nextResponse.ok) {
            const nextQuizzes = await nextResponse.json();
            const nextQuiz = nextQuizzes?.find(quiz => quiz.quiz_type === 'post');
            if (nextQuiz?.questions?.length) {
              setSlides(previous => previous.map(item => item.quizId !== 'post' ? item : {
                ...item,
                questionIds: nextQuiz.question_ids || nextQuiz.questions.map(question => question.question_id),
                questions: nextQuiz.questions.map(question => ({
                  question: question.question_text,
                  question_en: question.question_text_en,
                  choices: question.choices?.map(choice => ({ choice_text: choice.choice_text, choice_text_en: choice.choice_text_en })) || [],
                  type: question.question_type === 'fill' ? 'fill' : 'choice',
                })),
              }));
              setAnswersByQuiz(previous => ({ ...previous, post: {} }));
            }
          }
        } catch { /* The current set stays available if fetching the next draw fails. */ }
        setShowSummary(false);
        setShowPostTestFailModal(true);
        return;
      }
      setScores((prev) => ({ ...prev, [quizId]: result.score }));
      setQuizLocked((prev) => ({ ...prev, [quizId]: true }));
      if (quizId === "post") setShowSummary(true);
    } catch (error) {
      setFetchError(
        error instanceof Error
          ? error.message
          : "i18n:lesson.saveFailed"
      );
      return;
    } finally {
      setSavingQuiz(false);
    }

  };

  const handleNextSlide = async () => {
    if (!hasNext) return;

    if (!isQuiz) {
      setCurrentSlide((prev) => prev + 1);
      return;
    }

    if (!quizLocked[quizId]) {
      await submitQuiz();
      return;
    }

    setCurrentSlide((prev) => prev + 1);
  };

  const postPassingScore = postTotal > 0 ? Math.ceil(postTotal * 0.6) : 0;
  const postTestFinished = hasPostQuiz
    ? scores.post !== null
    : currentSlide === slides.length - 1 && !isQuiz;
  const postTestPassed = hasPostQuiz
    ? scores.post !== null && scores.post >= postPassingScore
    : true;

  const restartLesson = () => {
    setShowSummary(false);
    setShowPostTestFailModal(false);
    setCurrentSlide(1);
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-pysim-surface px-4 py-8">
        <SkeletonLoading variant="article" label={t("lesson.loading")} className="mx-auto max-w-5xl" />
      </div>
    );
  }

  if (lessonLock) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-pysim-surface px-6">
        <LessonLocked lock={lessonLock} onBack={() => onNavigate("learn")} />
      </div>
    );
  }

  if (fetchError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-pysim-surface px-6">
        <div className="max-w-xl rounded-2xl bg-white p-8 text-center whisper-shadow">
          <h2 className="text-2xl font-bold text-slate-900">
            {t("lesson.loadFailedTitle")}
          </h2>
          <p className="mt-3 text-slate-600">{authMessage(t, fetchError)}</p>
          <button
            onClick={() => onNavigate("learn")}
            className="mt-6 rounded-lg bg-slate-200 px-6 py-3 font-medium text-slate-700 transition-colors hover:bg-slate-300"
          >
            {t("lesson.backToLessons")}
          </button>
        </div>
      </div>
    );
  }

  if (!slide) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-pysim-surface text-pysim-on-surface-variant">
        {t("lesson.notFound")}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-pysim-surface text-pysim-on-surface">
      <div className="mx-auto mt-10 max-w-4xl p-6">
        {/* Progress, title and description sit on one backing so a busy
            theme does not run through them (UI review 2026-11-18). */}
        <div className="on-art on-art-block mb-5">
        <div className="mb-6 flex items-center gap-4">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-pysim-surface-container">
            <div
              className="h-full rounded-full bg-pysim-primary transition-all duration-500"
              style={{
                width: `${((currentSlide + 1) / Math.max(slides.length, 1)) * 100}%`,
              }}
            ></div>
          </div>
          <span className="text-xs font-bold text-pysim-on-surface-variant">
            {currentSlide + 1}/{slides.length}
          </span>
        </div>

        <h1 className="mb-4 text-3xl font-bold text-pysim-on-surface">
          {lessonFullTitle}
        </h1>
        {lessonDescription && <p className="mb-5 whitespace-pre-line text-pysim-on-surface-variant">{lessonDescription}</p>}
        </div>

        <div
          data-tour="lesson-content"
          className="flex min-h-[420px] flex-col justify-between rounded-xl bg-white p-6 whisper-shadow"
        >
          <AnimatePresence mode="wait">
            <Motion.div
              key={currentSlide}
              initial={{ opacity: 0, x: 40 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -40 }}
              transition={{ duration: 0.3 }}
              className="space-y-6"
            >
              <h2 className="text-2xl font-bold text-pysim-on-surface">
                {slideTitle(t, slide, i18n.language)}
              </h2>
              {isQuiz && completedQuizFromHistory[quizId] ? (
                <div className="space-y-4 rounded-xl border border-emerald-200 bg-emerald-50 p-5">
                  <p className="text-center text-lg font-bold text-emerald-800">{t("lesson.savedResult")}</p>
                  <p className="text-center text-xl font-bold text-emerald-700">
                    {t("lesson.score", { score: scores[quizId] ?? 0, total: quizId === "pre" ? preTotal : postTotal })}
                  </p>
                  <ol className="space-y-3">
                    {(completedQuizResults[quizId]?.questions || []).map((question, index) => {
                      const selectedAnswer = question.selected_answer ?? completedQuizResults[quizId]?.answers?.[index] ?? "";
                      const selectedChoice = question.choices?.find(choice => choice.choice_text === selectedAnswer);
                      return (
                        <li key={question.question_id ?? index} className="rounded-lg bg-white p-4">
                          <p className="font-semibold text-pysim-on-surface">
                            {index + 1}. <InlineMarkdown text={questionText({ question_text: question.question_text, question_text_en: question.question_text_en }, i18n.language)} />
                          </p>
                          <p className="mt-2 text-sm text-pysim-on-surface-variant">
                            <span className="font-semibold">{t("lesson.yourAnswer")}</span>{" "}
                            <InlineMarkdown text={selectedChoice ? choiceText(selectedChoice, i18n.language) : selectedAnswer || "—"} />
                          </p>
                        </li>
                      );
                    })}
                  </ol>
                </div>
              ) : null}
              {isQuiz && !completedQuizFromHistory[quizId] && quizId === "pre" && !quizLocked.pre ? (
                <p className="rounded-lg bg-pysim-primary/5 px-4 py-3 text-sm text-pysim-on-surface">
                  {t("lesson.preNote")}
                </p>
              ) : null}

              {!isQuiz && !slide.code && (
                <div className="space-y-5">
                  {slideBody && (
                    <div className="rounded-2xl border border-pysim-outline-variant/10 bg-pysim-surface-low p-6">
                      <p className="whitespace-pre-line text-lg leading-8 text-pysim-on-surface">
                        <InlineMarkdown text={slideBody} />
                      </p>
                    </div>
                  )}
                  {slide.src && (slide.video ? (
                    <video key={slide.src} src={slide.src} controls preload="metadata" aria-label={slideTitle(t, slide, i18n.language)} className="mx-auto max-h-[420px] w-full rounded-lg" />
                  ) : (
                    <SlideImage key={slide.src} src={slide.src} alt={slideTitle(t, slide, i18n.language) ||t("lesson.slideAlt")} />
                  ))}
                </div>
              )}

              {slide.code && !slide.files?.length && slideBody && (
                <div className="rounded-2xl border border-pysim-outline-variant/10 bg-pysim-surface-low p-6">
                  <p className="whitespace-pre-line text-lg leading-8 text-pysim-on-surface">
                    <InlineMarkdown text={slideBody} />
                  </p>
                </div>
              )}

              {slide.code && slide.files?.length > 0 && slideBody && (
                <div className="rounded-2xl border border-pysim-outline-variant/10 bg-pysim-surface-low p-6">
                  <p className="whitespace-pre-line text-lg leading-8 text-pysim-on-surface">
                    <InlineMarkdown text={slideBody} />
                  </p>
                </div>
              )}

              {slide.code && slide.files?.length > 0 && (
                <div className="rounded-xl bg-pysim-surface-low p-4">
                  <div className="mb-3 flex flex-wrap items-center gap-2" role="tablist" aria-label={t("lesson.files.tabs")}>
                    {currentFiles.map((file) => <div key={file.name} className="flex items-center gap-1">
                      <button type="button" role="tab" aria-selected={activeFile === file.name} onClick={() => setActiveFiles((previous) => ({ ...previous, [codeFilesKey]: file.name }))}
                        className={`rounded-lg px-3 py-2 font-mono text-xs ${activeFile === file.name ? 'bg-slate-800 text-white' : 'bg-white text-slate-700'}`}>{file.name}</button>
                      {slide.allowFileCreation && file.name !== starterFiles[0]?.name && <button type="button" aria-label={t("lesson.files.deleteNamed", { name: file.name })} title={t("lesson.files.delete")} onClick={() => {
                        setFilesBySlide((previous) => ({ ...previous, [codeFilesKey]: currentFiles.filter((item) => item.name !== file.name) }));
                        if (activeFile === file.name) setActiveFiles((previous) => ({ ...previous, [codeFilesKey]: starterFiles[0]?.name }));
                      }} className="rounded px-1 text-red-600 hover:bg-red-50">×</button>}
                    </div>)}
                    {slide.allowFileCreation && currentFiles.filter((file) => !starterFiles.some((starter) => starter.name === file.name)).length < 2 && <button type="button" onClick={() => {
                      const baseName = `file${currentFiles.length + 1}.txt`;
                      let name = baseName;
                      let suffix = 2;
                      while (currentFiles.some((file) => file.name.toLowerCase() === name.toLowerCase())) name = `file${suffix++}.txt`;
                      setFilesBySlide((previous) => ({ ...previous, [codeFilesKey]: [...currentFiles, { name, content: '' }] }));
                      setActiveFiles((previous) => ({ ...previous, [codeFilesKey]: name }));
                    }} className="rounded-lg border border-dashed border-slate-400 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">{t("lesson.files.create")}</button>}
                  </div>
                  <textarea
                    aria-label={`${t("lesson.codeAria")} ${activeFile || ''}`}
                    value={currentCode}
                    onChange={(event) => setFilesBySlide((previous) => ({
                      ...previous,
                      [codeFilesKey]: currentFiles.map((file) => file.name === activeFile ? { ...file, content: event.target.value } : file),
                    }))}
                    spellCheck={false}
                    className="min-h-[140px] w-full resize-y rounded-lg border border-slate-800 bg-slate-900 p-4 font-mono text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-pysim-primary/20"
                  />

                  <button
                    onClick={isRunning ? stopCode : runCode}
                    disabled={!isRunning && pyodideStatus !== "ready"}
                    className={`mt-4 flex items-center gap-2 rounded-lg px-5 py-2 text-sm font-bold transition-all disabled:cursor-not-allowed disabled:opacity-50 ${isRunning ? "bg-red-100 text-red-800 hover:bg-red-200" : "bg-amber-100 text-amber-900 hover:bg-amber-200"}`}
                  >
                    {isRunning ? <Square size={16} /> : <Play size={16} />}
                    {isRunning
                      ? t("codingWorkspace.stop")
                      : pyodideStatus === "loading"
                      ? t("lesson.loadingPython")
                      : t("lesson.runCode")}
                  </button>

                  {(visibleTerminalOutput.length > 0 || isWaitingInput) && (
                    <div className="mt-3 max-h-64 overflow-auto rounded-lg bg-slate-950 px-4 py-3 font-mono text-sm">
                      {visibleTerminalOutput.map((entry, index) => (
                        <div
                          key={`${index}-${entry.text}`}
                          className={`whitespace-pre-wrap ${
                            entry.type === "stderr"
                              ? "text-red-400"
                              : entry.type === "hint"
                                ? "text-amber-300 font-semibold"
                              : entry.type === "system"
                                ? "text-slate-400"
                                : entry.type === "command"
                                  ? "text-cyan-300"
                                  : "text-emerald-300"
                          }`}
                        >
                          {entry.type === "stderr" && !entry.text.startsWith("Error:")
                            ? `Error: ${entry.text}`
                            : entry.text}
                        </div>
                      ))}
                      {isWaitingInput && (
                        <InputPrompt
                          prompt={currentPrompt}
                          value={currentInput}
                          onChange={setCurrentInput}
                          onEnter={submitProgramInput}
                        showWaitingMessage={false}
                        />
                      )}
                    </div>
                  )}

                </div>
              )}

              {isQuiz && !completedQuizFromHistory[quizId] &&
                slide.questions.map((question, index) => (
                  <div
                    key={index}
                    className={`rounded-lg p-4 transition-colors ${
                      quizLocked[quizId]
                        ? "border border-pysim-primary/25 bg-pysim-primary/5"
                        : quizErrors[index]
                          ? "border border-red-200 bg-red-50"
                          : "bg-pysim-surface-low"
                    }`}
                  >
                    <p id={`q-${quizId}-${index}`} className="mb-3 font-bold text-pysim-on-surface">
                      {index + 1}. <InlineMarkdown text={questionText({ question_text: question.question, question_text_en: question.question_en }, i18n.language)} />
                    </p>

                    {question.type === "choice" && (
                      <div role="radiogroup" aria-labelledby={`q-${quizId}-${index}`}>
                      {question.choices.map((choice, choiceIndex) => (
                        <button
                          key={choiceIndex}
                          type="button"
                          role="radio"
                          aria-checked={answers[index] === choice.choice_text}
                          disabled={isLocked}
                          onClick={() =>
                            {
                              setQuizStatusMessage("");
                              setAnswersByQuiz((prev) => ({
                                ...prev,
                                [quizId]: { ...prev[quizId], [index]: choice.choice_text },
                              }));
                            }
                          }
                          className={`mb-2 block w-full rounded-lg px-4 py-3 text-left text-base font-medium transition-all ${
                            answers[index] === choice.choice_text
                              ? "bg-pysim-primary text-white"
                              : "bg-white text-pysim-on-surface hover:bg-slate-50"
                          }`}
                        >
                          <InlineMarkdown text={choiceText(choice, i18n.language)} />
                        </button>
                      ))}
                      </div>
                    )}

                    {question.type === "fill" && (
                      <input
                        disabled={isLocked}
                        value={answers[index] || ""}
                        onChange={(event) =>
                          {
                            setQuizStatusMessage("");
                            setAnswersByQuiz((prev) => ({
                              ...prev,
                              [quizId]: {
                                ...prev[quizId],
                                [index]: event.target.value,
                              },
                            }));
                          }
                        }
                        className="w-full rounded-lg border border-pysim-outline-variant/20 bg-white px-4 py-2 text-pysim-on-surface focus:outline-none focus:ring-2 focus:ring-pysim-primary/20"
                        placeholder={t("lesson.answerPlaceholder")}
                      />
                    )}

                    {quizErrors[index] && (
                      <p className="mt-2 text-sm font-medium text-pysim-error">
                        {t("lesson.answerThis")}
                      </p>
                    )}

                    {quizLocked[quizId] && (
                      <p className="mt-2 text-sm font-bold text-pysim-primary">
                        {t("lesson.saved")}
                      </p>
                    )}
                  </div>
                ))}

              {isQuiz && quizStatusMessage ? (
                <p className="mx-auto max-w-xl rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-center text-sm font-medium text-amber-800">
                  {quizStatusMessage}
                </p>
              ) : null}

              {isQuiz && !completedQuizFromHistory[quizId] && (
                <button
                  onClick={submitQuiz}
                  disabled={isLocked || savingQuiz}
                  className={`mx-auto block min-w-[180px] rounded-lg py-3 text-sm font-bold transition-all ${
                    isLocked
                      ? "bg-emerald-100 text-emerald-700"
                      : savingQuiz
                        ? "cursor-wait bg-pysim-primary/50 text-white"
                        : "bg-pysim-primary text-white hover:bg-pysim-primary/90"
                  }`}
                >
                  {isLocked
                    ? t("lesson.score", { score: scores[quizId] ?? 0, total: slide.questions.length })
                    : t("lesson.submit")}
                </button>
              )}
            </Motion.div>
          </AnimatePresence>

          {isQuiz && hasNext && !canGoNext() ? (
            <p className="mt-6 text-right text-sm text-pysim-on-surface-variant">{t("lesson.answerAll")}</p>
          ) : null}
          <div className="mt-6 flex items-center justify-between">
            {hasPrev ? (
              <button
                onClick={() => setCurrentSlide((prev) => prev - 1)}
                className="flex h-12 w-12 items-center justify-center rounded-xl bg-slate-200 text-slate-700 transition-colors hover:bg-slate-300"
                aria-label={t("lesson.prev")}
              >
                <ChevronLeft size={24} strokeWidth={2.75} />
              </button>
            ) : (
              <div className="h-12 w-12" />
            )}

            {hasNext ? (
              <button
                onClick={handleNextSlide}
                disabled={!canGoNext()}
                className={`flex h-12 w-12 items-center justify-center rounded-xl transition-all ${
                  canGoNext()
                    ? "bg-pysim-primary text-white shadow-sm hover:bg-pysim-primary/90"
                    : "cursor-not-allowed bg-slate-200 text-slate-500"
                }`}
                aria-label={t("lesson.next")}
              >
                <ChevronRight size={24} strokeWidth={2.75} />
              </button>
            ) : (
              <div className="h-12 w-12" />
            )}
          </div>
        </div>

<div className="mt-12 flex items-center justify-between border-t border-pysim-outline-variant/10 pt-6">
  {/* Back button, left side */}
  <button
    onClick={() => onNavigate("learn")}
    className="rounded-lg bg-slate-200 px-6 py-3 font-medium text-slate-700 transition-colors hover:bg-slate-300"
  >
    {t("lesson.back")}
  </button>

  {/* Right-side buttons: story challenge and practice */}
  <div className="flex items-center gap-3">
    <button
      onClick={() => (postTestPassed ? onNavigate?.("mini-game", lessonId) : restartLesson())}
      disabled={!postTestFinished}
      className={`rounded-lg px-6 py-3 text-sm font-bold transition-colors ${
        postTestFinished
          ? "bg-pysim-primary text-white hover:bg-pysim-primary/90"
          : "cursor-not-allowed bg-slate-200 text-slate-500"
      }`}
    >
      {t("lesson.startStory")}
    </button>

    <button
      onClick={() => (postTestPassed ? onNavigate("exercise", resolvedLessonId) : restartLesson())}
      disabled={!postTestFinished}
      data-tour="lesson-exercise"
      className={`rounded-lg px-6 py-3 text-sm font-bold transition-colors ${
        postTestFinished
          ? "bg-emerald-600 text-white hover:bg-emerald-700"
          : "cursor-not-allowed bg-slate-200 text-slate-500"
      }`}
    >
      {t("lesson.goPractice")}
    </button>
  </div>
</div>
{/* The two buttons above stay greyed out until the post-test is done;
    say so instead of leaving them silently dead (UI review 2026-11-18). */}
{!postTestFinished ? (
  <p className="mt-3 text-right text-sm text-pysim-on-surface-variant">
    {t("lesson.finishPostFirst")}
  </p>
) : null}
      </div>

      {lessonTutorial ? (
        <>
          <WebTutorialModal
            onOpen={openGuide}
            tutorial={lessonTutorial}
            isOpen={showTutorial}
            onClose={() => setShowTutorial(false)}
            onComplete={() => setShowTutorial(false)}
          />
        </>
      ) : null}

      {showPostTestFailModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-pysim-on-surface/30 backdrop-blur-sm">
          <div className="w-full max-w-md space-y-4 rounded-xl bg-white p-8 text-center whisper-shadow">
            <h2 className="text-2xl font-bold text-amber-600">{t("lesson.failTitle")}</h2>
            <p className="text-pysim-on-surface">
              {t("lesson.failBody")}
            </p>
            <p className="text-sm text-pysim-on-surface-variant">
              {t("lesson.failHint")}
            </p>
            <div className="flex justify-center gap-4 pt-4">
              <button
                onClick={restartLesson}
                className="rounded-lg bg-pysim-primary px-5 py-2 text-sm font-bold text-white transition-all hover:bg-pysim-primary/90"
              >
                {t("lesson.relearn")}
              </button>
              <button
                onClick={() => setShowPostTestFailModal(false)}
                className="rounded-lg bg-slate-200 px-5 py-2 text-sm font-bold text-slate-700 transition-colors hover:bg-slate-300"
              >
                {t("lesson.close")}
              </button>
            </div>
          </div>
        </div>
      )}

      {showSummary && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-pysim-on-surface/30 backdrop-blur-sm">
          <div className="w-full max-w-md space-y-4 rounded-xl bg-white p-8 text-center whisper-shadow">
            <h2 className="text-2xl font-bold text-pysim-primary">{t("lesson.summaryTitle")}</h2>

            {scores.pre !== null && (
              <p className="text-pysim-on-surface">
                {t("lesson.preScore")}
                <span className="font-bold text-pysim-primary"> {scores.pre} / {preTotal}</span>
              </p>
            )}
            <p className="text-pysim-on-surface">
              {t("lesson.postScore")}
              <span className="font-bold text-pysim-primary">
                {" "}
                {scores.post ?? 0} / {postTotal}
              </span>
            </p>

            {scores.pre !== null && (
              <p className="font-bold text-pysim-secondary">
                {t("lesson.improvement", { n: Math.max(0, Math.round((((scores.post ?? 0) / (postTotal || 1)) - (scores.pre / (preTotal || 1))) * 100)) })}
              </p>
            )}

            <div className="flex justify-center gap-4 pt-4">
              <button
                onClick={() => {
                  if (postTestPassed) {
                    setShowSummary(false);
                    onNavigate("exercise", resolvedLessonId);
                    return;
                  }
                  restartLesson();
                }}
                data-label={postTestPassed ? t("lesson.goPractice") : t("lesson.relearn")}
                className="relative rounded-lg bg-pysim-primary px-5 py-2 text-sm font-bold text-transparent transition-all hover:bg-pysim-primary/90 before:absolute before:inset-0 before:flex before:items-center before:justify-center before:text-white before:content-[attr(data-label)]"
              >
                {postTestPassed ? t("lesson.goPractice") : t("lesson.relearn")}
              </button>
              <button
                onClick={() => setShowSummary(false)}
                className="rounded-lg bg-slate-200 px-5 py-2 text-sm font-bold text-slate-700 transition-colors hover:bg-slate-300"
              >
                {t("lesson.close")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

