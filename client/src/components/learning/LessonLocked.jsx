import { useTranslation } from "react-i18next";

// The server answers 403 { code: 'lesson_locked', reason, requiredLevel |
// previousLessonId } for every endpoint of a lesson the learning page shows
// locked (server/lessonAccess.js, bug M3). The lesson page, its exercises and
// its mini-game all show the same screen for it; utils/lessonLock.js reads it.

export default function LessonLocked({ lock, onBack }) {
  const { t } = useTranslation();
  const reason = lock?.reason === "level"
    ? t("lessonLock.level", { n: lock.requiredLevel })
    : t("lessonLock.previous");
  return (
    <div className="mx-auto max-w-xl rounded-3xl bg-white/90 p-10 text-center shadow-sm">
      <h2 className="text-2xl font-bold text-slate-900">{t("lessonLock.title")}</h2>
      <p className="mt-3 text-slate-600">{reason}</p>
      {onBack && (
        <button
          type="button"
          onClick={onBack}
          className="mt-6 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-700"
        >
          {t("lessonLock.back")}
        </button>
      )}
    </div>
  );
}
