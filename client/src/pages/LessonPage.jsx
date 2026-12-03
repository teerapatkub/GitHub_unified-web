import React, { useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { ChevronLeft, ChevronRight, Play } from "lucide-react";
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
  const [answersByQuiz, setAnswersByQuiz] = useState({ pre: {}, post: {} });
  const [scores, setScores] = useState({ pre: null, post: null });
  const [quizMeta, setQuizMeta] = useState({ preTotal: 0, postTotal: 0 });
  const [quizLocked, setQuizLocked] = useState({ pre: false, post: false });
  const [quizErrors, setQuizErrors] = useState({});
  const [quizStatusMessage, setQuizStatusMessage] = useState("");
  const [showSummary, setShowSummary] = useState(false);
  const [showPostTestFailModal, setShowPostTestFailModal] = useState(false);
  const [showTutorial, setShowTutorial] = useState(false);
  const openGuide = () => setShowTutorial(true);
  const lessonTutorial = getWebTutorial("lesson-page");
  const [editableCodes, setEditableCodes] = useState({});
  const [savingQuiz, setSavingQuiz] = useState(false);
  const {
    status: pyodideStatus,
    runCode: runPythonCode,
    clearOutput,
    setOnOutput,
  } = usePyodide();

  const slide = slides[currentSlide];
  const codeSlideKey = slide?.code
    ? buildSlideCodeKey(slide, currentSlide)
    : null;
  // Code slides mix an explanation, the code and its printed output; only the
  // code goes into the editor and the runner (utils/codeSlide.js).
  const slideBody = slide ? slideContent(slide, i18n.language) : "";
  const codeParts = slide?.code ? splitCodeSlide(slideBody) : null;
  const currentCode = codeSlideKey
    ? editableCodes[codeSlideKey] ?? codeParts?.code ?? ""
    : "";

  useEffect(() => {
    setOnOutput(setTerminalOutput);
    return () => setOnOutput(null);
  }, [setOnOutput]);

  useEffect(() => {
    if (!codeSlideKey) return;
    setTerminalOutput([]);
    clearOutput();
    setIsRunning(false);
  }, [codeSlideKey, clearOutput]);

  useEffect(() => {
    setLessonDetails(null);
    setCurrentSlide(0);
    setAnswersByQuiz({ pre: {}, post: {} });
    setScores({ pre: null, post: null });
    setQuizMeta({ preTotal: 0, postTotal: 0 });
    setQuizLocked({ pre: false, post: false });
    setQuizErrors({});
    setQuizStatusMessage("");
    setShowSummary(false);
    setShowPostTestFailModal(false);
    setTerminalOutput([]);
    setEditableCodes({});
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

        const shouldLoadQuizAttempts = Boolean(user?.user_id && !user?.isGuest);

        const [slidesRes, quizRes, quizAttemptsRes, detailsRes] = await Promise.all([
          fetch(`${API_BASE}/api/lessons/${resolvedLessonId}/slides`, options),
          fetch(`${API_BASE}/api/lessons/${resolvedLessonId}/quizzes`, options),
          shouldLoadQuizAttempts
            ? fetch(`${API_BASE}/api/lessons/${resolvedLessonId}/quiz-results/${user.user_id}`, options)
            : Promise.resolve(null),
          fetch(`${API_BASE}/api/lessons/${resolvedLessonId}`, options),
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
        if (detailsRes.ok) setLessonDetails(await detailsRes.json());
        const attemptRows =
          quizAttemptsRes && quizAttemptsRes.ok ? await quizAttemptsRes.json() : [];
        const attemptsByQuizType = Array.isArray(attemptRows)
          ? Object.fromEntries(
              attemptRows.map((attempt) => [attempt.quiz_type, attempt])
            )
          : {};

        const lessonSlides = Array.isArray(slidesData)
          ? slidesData.map((item) => ({
              title: item.title,
              title_en: item.slide_title_en ?? item.title_en,
              src: assetUrl(item.slide_src),
              content: item.slide_content,
              content_en: item.slide_content_en,
              code: item.slide_type === "code",
              video: item.slide_type === "video",
              quiz: false,
            }))
          : [];

        const quizSlides = (Array.isArray(rawQuizData) ? rawQuizData : []).map(
          (quiz) => ({
            titleKey:
              quiz.quiz_type === "pre"
                ? "lesson.preTest"
                : "lesson.postTest",
            quiz: true,
            quizId: quiz.quiz_type,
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
        const persistedPostAttempt =
          attemptsByQuizType.post &&
          attemptsByQuizType.post.score >=
            getPostPassingScore(
              attemptsByQuizType.post.total_questions ||
                postQuizData?.questions?.length ||
                0
            )
            ? attemptsByQuizType.post
            : null;

        setQuizMeta({
          preTotal: preQuizData?.questions?.length || 0,
          postTotal: postQuizData?.questions?.length || 0,
        });

        setScores({
          pre: attemptsByQuizType.pre?.score ?? null,
          post: persistedPostAttempt?.score ?? null,
        });
        setQuizLocked({
          pre: Boolean(attemptsByQuizType.pre),
          post: Boolean(persistedPostAttempt),
        });
        setAnswersByQuiz({
          pre: attemptsByQuizType.pre?.answers || {},
          post: persistedPostAttempt?.answers || {},
        });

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
    if (!codeSlideKey || !currentCode.trim() || pyodideStatus !== "ready") {
      return;
    }

    setIsRunning(true);
    clearOutput();

    runPythonCode(currentCode)
      .then((result) => {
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
        setIsRunning(false);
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
  const getPostPassingScore = (totalQuestions) =>
    totalQuestions > 0 ? Math.ceil(totalQuestions * 0.6) : 0;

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
              {isQuiz && quizId === "pre" && !quizLocked.pre ? (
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

              {slide.code && codeParts?.intro && (
                <div className="rounded-2xl border border-pysim-outline-variant/10 bg-pysim-surface-low p-6">
                  <p className="whitespace-pre-line text-lg leading-8 text-pysim-on-surface">
                    <InlineMarkdown text={codeParts.intro} />
                  </p>
                </div>
              )}

              {slide.code && (
                <div className="rounded-xl bg-pysim-surface-low p-4">
                  <textarea
                    aria-label={t("lesson.codeAria")}
                    value={currentCode}
                    onChange={(event) =>
                      setEditableCodes((prev) => ({
                        ...prev,
                        [codeSlideKey]: event.target.value,
                      }))
                    }
                    spellCheck={false}
                    className="min-h-[140px] w-full resize-y rounded-lg border border-slate-800 bg-slate-900 p-4 font-mono text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-pysim-primary/20"
                  />

                  <button
                    onClick={runCode}
                    disabled={isRunning || pyodideStatus !== "ready"}
                    className="mt-4 flex items-center gap-2 rounded-lg bg-amber-100 px-5 py-2 text-sm font-bold text-amber-900 transition-all hover:bg-amber-200 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Play size={16} />
                    {pyodideStatus === "loading"
                      ? t("lesson.loadingPython")
                      : isRunning
                        ? t("lesson.running")
                        : t("lesson.runCode")}
                  </button>

                  {terminalOutput.length > 0 && (
                    <div className="mt-3 max-h-64 overflow-auto rounded-lg bg-slate-950 px-4 py-3 font-mono text-sm">
                      {terminalOutput.map((entry, index) => (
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
                    </div>
                  )}

                  {codeParts?.output && (
                    <div className="mt-3 rounded-lg border border-pysim-outline-variant/20 bg-white px-4 py-3">
                      <p className="text-xs font-bold text-pysim-on-surface-variant">{t("lesson.expectedOutput")}</p>
                      <pre className="mt-1 whitespace-pre-wrap font-mono text-sm text-pysim-on-surface">{codeParts.output}</pre>
                    </div>
                  )}
                </div>
              )}

              {isQuiz &&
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

              {isQuiz && (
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

            <p className="text-pysim-on-surface">
              {t("lesson.preScore")}
              <span className="font-bold text-pysim-primary">
                {" "}
                {scores.pre ?? 0} / {preTotal}
              </span>
            </p>

            <p className="text-pysim-on-surface">
              {t("lesson.postScore")}
              <span className="font-bold text-pysim-primary">
                {" "}
                {scores.post ?? 0} / {postTotal}
              </span>
            </p>

            <p className="font-bold text-pysim-secondary">
              {t("lesson.improvement", { n: Math.max(0, Math.round((((scores?.post ?? 0) / (postTotal || 1)) - ((scores?.pre ?? 0) / (preTotal || 1))) * 100)) })}
            </p>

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

