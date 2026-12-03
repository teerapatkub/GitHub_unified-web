import { useEffect, useLayoutEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import "./NotFoundPage.css";

// Any address no route matches (bug report M5: it used to show a blank page).
// A terminal types a short Python session that fails with a 404 and then
// suggests going back, over and over; the cat from the logo lies on its top
// edge watching it. Option B of docs/mockups/404-options.html, chosen
// 2026-12-03, with the cat added. The page stands alone: onShown(true) tells
// the app to hide its menu bar, onShown(false) brings it back on leaving.

const TYPE_MS = 45;
const AFTER_TYPED_MS = 300;
const BEFORE_OUTPUT_MS = 260;
const HOLD_MS = 2600;
const MAX_PATH = 40;

const shortPath = (path) => (path.length > MAX_PATH ? `${path.slice(0, MAX_PATH - 1)}…` : path);

// Each line is [segments, typed]: a typed line is what the learner enters at
// the prompt, the others are what Python prints back.
function sessionLines(t, path) {
  const prompt = ["nf-muted", ">>> "];
  return [
    [[prompt, ["nf-fn", "open_page"], ["", "("], ["nf-str", `"${path}"`], ["", ")"]], true],
    [[["nf-muted", "Traceback (most recent call last):"]], false],
    [[["nf-muted", '  File "<pyarena>", line 1, in <module>']], false],
    [[["nf-err", `PageNotFoundError: 404 — ${t("notFound.error")}`]], false],
    [[prompt, ["nf-kw", "print"], ["", "("], ["nf-str", `"${t("notFound.print")}"`], ["", ")"]], true],
    [[["nf-ok", t("notFound.print")]], false],
  ];
}

const plain = (segments) => segments.map(([, text]) => text).join("");
const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

function Line({ segments }) {
  return (
    <div>
      {segments.map(([cls, text], i) => (cls ? <span key={i} className={cls}>{text}</span> : text))}
    </div>
  );
}

export default function NotFoundPage({ onShown }) {
  const { t, i18n } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  useLayoutEffect(() => {
    onShown?.(true);
    return () => onShown?.(false);
  }, [onShown]);
  const path = shortPath(location.pathname);
  const lines = sessionLines(t, path);
  const reduceMotion = typeof window !== "undefined"
    && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  // done: lines printed in full; typing: characters of line `done` typed so far.
  const [state, setState] = useState({ done: reduceMotion ? lines.length : 0, typing: 0 });

  useEffect(() => {
    if (reduceMotion) return undefined;
    let stopped = false;
    const all = sessionLines(t, path);
    (async () => {
      while (!stopped) {
        setState({ done: 0, typing: 0 });
        for (let i = 0; i < all.length && !stopped; i += 1) {
          const [segments, typed] = all[i];
          if (typed) {
            const length = plain(segments).length;
            for (let n = 1; n <= length && !stopped; n += 1) {
              setState({ done: i, typing: n });
              await wait(TYPE_MS);
            }
            await wait(AFTER_TYPED_MS);
          } else {
            await wait(BEFORE_OUTPUT_MS);
          }
          if (!stopped) setState({ done: i + 1, typing: 0 });
        }
        await wait(HOLD_MS);
      }
    })();
    return () => { stopped = true; };
    // Restart when the language or the address changes.
  }, [t, i18n.language, path, reduceMotion]);

  const current = lines[state.done];
  const finished = state.done >= lines.length;
  const canGoBack = typeof window !== "undefined" && window.history.length > 1;

  return (
    <div className="nf-page">
      <div className="nf-wrap">
        <div className="nf-stage" aria-hidden="true">
          <img className="nf-cat" src="/cat-mascot.png" alt="" width="132" height="132" />
          <div className="nf-term">
            <div className="nf-head"><i /><i /><i /><span>pyarena — python</span></div>
            <div className="nf-body">
              {lines.slice(0, state.done).map(([segments], i) => <Line key={i} segments={segments} />)}
              {!finished && current?.[1] && state.typing > 0 && (
                <div>{plain(current[0]).slice(0, state.typing)}<span className="nf-cursor" /></div>
              )}
              {finished && !reduceMotion && (
                <div><span className="nf-muted">{">>> "}</span><span className="nf-cursor" /></div>
              )}
            </div>
          </div>
        </div>

        <div className="nf-under">
          <h1>{t("notFound.title")}</h1>
          <p>{t("notFound.body")}</p>
          <div className="nf-btns">
            <button type="button" className="nf-btn nf-primary" onClick={() => navigate("/")}>
              {t("notFound.home")}
            </button>
            {canGoBack && (
              <button type="button" className="nf-btn nf-ghost" onClick={() => navigate(-1)}>
                {t("notFound.back")}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
