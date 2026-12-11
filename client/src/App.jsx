import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { BrowserRouter, Routes, Route, useNavigate, useLocation, useParams, Navigate } from 'react-router-dom';
import {
  BookOpen, Target, FlaskConical, Palette
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { TheInfiniteGrid } from './components/ui/the-infinite-grid';
import MouseEffectLayer from './components/MouseEffectLayer';
import ThemeSceneLayer from './components/ThemeSceneLayer';
import usePauseThemeScene from './fx/usePauseThemeScene.js';
import AchievementUnlockPopup from './components/AchievementUnlockPopup';
import ModeEntryHeader from './components/ModeEntryHeader';
import TourHost from './components/tour/TourHost';
import useModeTransition from './hooks/useModeTransition';
import { currentPlayer, signOut, isOAuthReturn, isRecovery } from './auth/session';
import { getSupabaseClient } from './supabaseClient.js';
import GameModeLocked from './pages/GameModeLocked';
import { canEnterGameModes } from './utils/gameModeAccess.js';
import { API_BASE } from './config/api.js';
import { accessForRoute, leavesLoginPage, loginUrlFor, returnDestination } from './auth/route-access.js';
import { createAuthRestorer } from './auth/restore-state.js';
import SkeletonLoading from './components/ui/Skeleton.jsx';
import { titleForPath } from './config/routeTitles.js';
import ToastHost from './components/ui/ToastHost.jsx';
// Not lazy: loading it would show the menu bar for a moment before it hides it.
import NotFoundPage from './pages/NotFoundPage';

// Route components load only when visited, keeping the initial bundle small.
const LearningPage = lazy(() => import('./pages/LearningPage'));
const LessonPage = lazy(() => import('./pages/LessonPage'));
const ExercisePage = lazy(() => import('./pages/ExercisePage'));
const MiNi_Game = lazy(() => import('./pages/MiNi_Game'));
const PicturePuzzlePage = lazy(() => import('./pages/PicturePuzzlePage'));
const MiniGameHub = lazy(() => import('./pages/MiniGameHub'));
const PixelthonHome = lazy(() => import('./pages/PixelthonHome'));
const PixelthonCreate = lazy(() => import('./pages/PixelthonCreate'));
const FriendLogin = lazy(() => import('./pages/FriendLogin'));
const ShopPage = lazy(() => import('./pages/ShopPage'));
const Achievements = lazy(() => import('./pages/Achievements'));
const LeaderboardPage = lazy(() => import('./pages/LeaderboardPage'));

const CompetitiveArena = lazy(() => import('./pages/CompetitiveArena'));
const ArcadeBattleRoyale = lazy(() => import('./pages/Arcade/ArcadeBattleRoyale'));
const ArcadeHistoryPage = lazy(() => import('./pages/Arcade/ArcadeHistoryPage'));
const ChallengePage = lazy(() => import('./pages/ChallengePage'));
const AiTaskPage = lazy(() => import('./components/learning/AiTaskPage'));
const PromotionExamPage = lazy(() => import('./pages/PromotionExamPage'));
const ProfilePage = lazy(() => import('./pages/ProfilePage'));
const AppearancePage = lazy(() => import('./pages/AppearancePage'));
const Dashboard = lazy(() => import('./admin/pages/Dashboard'));
const ManageAccount = lazy(() => import('./admin/pages/ManageAccount'));
const ThemePage = lazy(() => import('./admin/pages/ThemePage'));
const AddLesson = lazy(() => import('./admin/pages/AddLesson'));
const StudentProgressPage = lazy(() => import('./admin/pages/StudentProgressPage'));
const Leaderboard = lazy(() => import('./admin/pages/Leaderboard'));
const CompetitiveChallengePage = lazy(() => import('./admin/pages/CompetitiveChallengePage'));

// An authError that starts with this is a translation key, not text, so it is
// translated at render time and follows a language switch.
const I18N_KEY_PREFIX = 'i18n:';

// ######################################################################
// ### MAIN APP
// ######################################################################
export default function App() {
  const audioRef = useRef(null);

  useEffect(() => {
    const savedVolume = localStorage.getItem('musicVolume') || 50;
    if (audioRef.current) {
      audioRef.current.volume = savedVolume / 100;
      audioRef.current.play().catch(() => console.log('Background music waits for the first click on the page'));
    }
  }, []);

  return (
    <BrowserRouter>
      <audio
        ref={audioRef}
        id="bg-music"
        src="/assets/music/Monplaisir.mp3"
        loop
        hidden
        preload="none"
      />
      <AppContent />
    </BrowserRouter>
  );
}

// ######################################################################
// ### APP CONTENT (Inside Router)
// ######################################################################
function SupabaseConnectionTest() {
  const [result, setResult] = useState({ loading: true, error: '', data: null });

  useEffect(() => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    let active = true;
    async function checkConnection() {
      try {
        const supabase = getSupabaseClient();
        const { data, error } = await supabase
          .from('arcade_items')
          .select('item_id,item_code,name_th,name_en,price,icon,type')
          .order('item_id')
          .limit(20)
          .abortSignal(controller.signal);
        if (error) throw new Error('Supabase query failed. Check network access, API key, table grants, and SELECT policies.');
        if (active) setResult({ loading: false, error: '', data });
      } catch (error) {
        if (active) setResult({ loading: false, error: error.message, data: null });
      } finally {
        clearTimeout(timeout);
      }
    }
    checkConnection();
    return () => {
      active = false;
      clearTimeout(timeout);
      controller.abort();
    };
  }, []);

  return (
    <section className="mx-auto w-full max-w-3xl p-6 text-white" aria-label="Supabase connection test">
      <h1 className="mb-4 text-2xl font-bold">Supabase connection test{/* i18n-ignore: admin diagnostic page */}</h1>
      <p>Read-only query: arcade_items (up to 20 public shop items).{/* i18n-ignore: admin diagnostic page */}</p>
      {result.loading && <SkeletonLoading variant="table" label="Connecting to Supabase…" className="mt-4" />}
      {result.error && <p role="alert" className="mt-4 text-red-300">{result.error}</p>}
      {result.data !== null && (
        <>
          <p role="status" className="mt-4">Connected. Returned {result.data.length} rows.{/* i18n-ignore: admin diagnostic page */}</p>
          {result.data.length === 0 && <p>No visible rows. The table may be empty or row-level security may hide its rows.{/* i18n-ignore: admin diagnostic page */}</p>}
          <pre className="mt-4 max-w-full overflow-auto rounded bg-black/30 p-4">{JSON.stringify(result.data, null, 2)}</pre>
        </>
      )}
    </section>
  );
}


// A <main> or a <div> with the same box, picked per route.
// Old links and bookmarks to a lesson's story stage, from before /mini-game
// became the picture mini game (2026-12-10).
function StoryStageRedirect() {
  const { lessonId } = useParams();
  const { search, hash } = useLocation();
  return <Navigate to={`/story/${encodeURIComponent(lessonId)}${search}${hash}`} replace />;
}

function PageArea({ as = 'main', ...props }) {
  return as === 'main' ? <main {...props} /> : <div {...props} />;
}

function AppContent() {
  const navigate = useNavigate();
  const location = useLocation();
  useModeTransition(location.pathname);
  const { t, i18n } = useTranslation();
  const taskLang = String(i18n.resolvedLanguage || '').startsWith('en') ? 'en' : 'th';

  // One title per page, in the reader's language (Spec 0005 #11).
  useEffect(() => {
    document.title = titleForPath(location.pathname, t);
  }, [location.pathname, t]);

  // Cached cosmetics are presentation only; access starts closed until /auth/me verifies it.
  const [user, setUser] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  // The 404 page stands alone, without the menu bar; it says so while shown.
  const [notFoundShown, setNotFoundShown] = useState(false);
  const [authError, setAuthError] = useState('');
  const isAuthenticated = Boolean(user && !user.isGuest);

  const syncUserToState = useCallback((nextUser) => {
    if (!nextUser) return;
    setUser(nextUser);
    localStorage.setItem('user', JSON.stringify(nextUser));
    window.dispatchEvent(new CustomEvent('pysim:user-updated', {
      detail: { user: nextUser },
    }));
  }, []);

  const refreshUserProfile = useCallback(async (injectedUser = null) => {
    const currentUser = injectedUser || JSON.parse(localStorage.getItem('user') || 'null');
    if (!currentUser || currentUser.isGuest) return;
    const uid = currentUser.user_id || currentUser.id;
    if (!uid) return;

    try {
      const response = await fetch(`${API_BASE}/api/user/profile/${uid}`);
      if (response.status === 404) {
        localStorage.removeItem('user');
        setUser(null);
        window.location.href = '/';
        return;
      }
      if (!response.ok) return;
      const profile = await response.json();
      const stillSignedIn = JSON.parse(localStorage.getItem('user') || 'null');
      if (Number(stillSignedIn?.user_id || stillSignedIn?.id) !== Number(uid)) return;
      syncUserToState({ ...currentUser, ...profile, isGuest: false });
    } catch {
      // keep existing local profile if refresh fails
    }
  }, [syncUserToState]);

  const getPresenceInfo = useCallback((pathname) => {
    if (pathname.startsWith('/admin')) {
      return { mode: 'admin', activityLabel: 'อยู่ในหน้าแอดมิน' }; // i18n-ignore: admin pages stay Thai; this label is sent to the server and shown only on admin pages
    }
    if (pathname.startsWith('/lesson')) {
      return { mode: 'learn', activityLabel: 'กำลังอ่านบทเรียน' }; // i18n-ignore: admin pages stay Thai; this label is sent to the server and shown only on admin pages
    }
    if (pathname.startsWith('/exercise') || pathname.startsWith('/debug')) {
      return { mode: 'exercise', activityLabel: 'กำลังทำแบบฝึกหัด' }; // i18n-ignore: admin pages stay Thai; this label is sent to the server and shown only on admin pages
    }
    if (pathname.startsWith('/story')) {
      return { mode: 'mini-game', activityLabel: 'กำลังเล่นด่านเรื่องราว' }; // i18n-ignore: admin pages stay Thai; this label is sent to the server and shown only on admin pages
    }
    if (pathname.startsWith('/mini-game')) {
      return { mode: 'picture', activityLabel: 'กำลังเล่นมินิเกมวาดภาพ' }; // i18n-ignore: admin pages stay Thai; this label is sent to the server and shown only on admin pages
    }
    if (pathname.startsWith('/challenge')) {
      return { mode: 'challenge', activityLabel: 'กำลังทำความท้าทาย' }; // i18n-ignore: admin pages stay Thai; this label is sent to the server and shown only on admin pages
    }
    if (
      pathname.startsWith('/online') ||
      pathname.startsWith('/competitive-arena') ||
      pathname.startsWith('/matchmaking') ||
      pathname.startsWith('/join-room') ||
      pathname.startsWith('/lobby')
    ) {
      return { mode: 'online', activityLabel: 'กำลังเล่นโหมดออนไลน์' }; // i18n-ignore: admin pages stay Thai; this label is sent to the server and shown only on admin pages
    }
    if (pathname.startsWith('/shop')) {
      return { mode: 'shop', activityLabel: 'กำลังดูร้านค้า' }; // i18n-ignore: admin pages stay Thai; this label is sent to the server and shown only on admin pages
    }
    return { mode: 'learn', activityLabel: 'กำลังดูบทเรียน' }; // i18n-ignore: admin pages stay Thai; this label is sent to the server and shown only on admin pages
  }, []);

  useEffect(() => {
    const restorer = createAuthRestorer({
      fetchPlayer: currentPlayer,
      onPlayer: player => {
        if (player) syncUserToState(player);
        else { setUser(null); localStorage.removeItem('user'); }
      },
      onError: setAuthError,
      onReady: () => setAuthReady(true),
    });
    const onSessionChanged = event => {
      if (event.detail?.event === 'SIGNED_OUT') {
        restorer.signedOut();
        return;
      }
      restorer.restore();
    };
    restorer.restore();
    window.addEventListener('pyarena:session-changed', onSessionChanged);
    return () => { restorer.stop(); window.removeEventListener('pyarena:session-changed', onSessionChanged); };
  }, [syncUserToState]);

  useEffect(() => {
    const onUserUpdated = (event) => {
      if (event.detail?.user) {
        setUser(current => {
          if (!current || Number(event.detail.user.user_id) !== Number(current.user_id)) return current;
          const next = { ...event.detail.user, user_id: current.user_id, role: current.role, username: current.username, isGuest: false };
          localStorage.setItem('user', JSON.stringify(next));
          return next;
        });
      }
    };
    window.addEventListener('pysim:user-cosmetic-equipped', onUserUpdated);
    window.addEventListener('pysim:user-updated', onUserUpdated);
    return () => {
      window.removeEventListener('pysim:user-cosmetic-equipped', onUserUpdated);
      window.removeEventListener('pysim:user-updated', onUserUpdated);
    };
  }, []);

  useEffect(() => {
    if (!user || user.isGuest) return;

    refreshUserProfile();

    const prewarmTasks = async () => {
      try {
        const response = await fetch(`${API_BASE}/api/learning/ai-task?userId=${user.user_id}&mode=challenge&prewarm=1`);
        if (response.ok) {
          const payload = await response.json();
          if (payload?.task) {
            sessionStorage.setItem(`learning-ai-task:${user.user_id}:challenge:${taskLang}`, JSON.stringify(payload.task));
          }
        }
      } catch {
        // ignore prewarm errors
      }
    };

    prewarmTasks();

    const interval = setInterval(() => {
      if (!document.hidden) refreshUserProfile();
    }, 60000);

    // Coming back to the tab is when another device may have changed coins;
    // at most once every 10 s so focus churn does not become a poll.
    let lastFocusRefresh = Date.now();
    const onFocus = () => {
      if (Date.now() - lastFocusRefresh < 10000) return;
      lastFocusRefresh = Date.now();
      refreshUserProfile();
    };
    window.addEventListener('focus', onFocus);

    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', onFocus);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.user_id, taskLang]);

  const presenceUserId = user && !user.isGuest ? user.user_id : null;
  useEffect(() => {
    if (!presenceUserId) return;

    const sendPresence = () => {
      const presence = getPresenceInfo(location.pathname);
      fetch(`${API_BASE}/api/presence`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: presenceUserId,
          currentPath: location.pathname,
          ...presence,
        }),
      }).catch(() => {
        // Presence is best-effort; the app should keep working if the API is unavailable.
      });
    };

    sendPresence();
    const interval = setInterval(sendPresence, 30000);
    return () => clearInterval(interval);
  }, [getPresenceInfo, location.pathname, presenceUserId]);

  // === Login Success ===
  const handleLoginSuccess = async () => {
    try {
      const player = await currentPlayer();
      if (!player) throw new Error(`${I18N_KEY_PREFIX}app.signInAgain`);
      syncUserToState(player);
      setAuthError('');
      if (player.level > 0 || player.role === 'admin') {
        navigate(returnDestination(location) || (player.role === 'admin' ? '/admin/dashboard' : '/learn'), { replace: true });
      }
    } catch (error) { setAuthError(error.message); }
  };

  const handleLogout = async () => {
    try {
      await signOut();
      setAuthError('');
    } catch (error) {
      setAuthError(error.message);
    } finally {
      setUser(null);
      navigate('/login', { replace: true });
    }
  };

  // === Lesson Navigation (Bridge for friend's onNavigate) ===
  const [currentLessonId, setCurrentLessonId] = useState(null);
  const [currentModule, setCurrentModule] = useState(null);

  const handleNavigate = (page, lessonId = null, module = null) => {
    if (lessonId !== null && lessonId !== undefined) setCurrentLessonId(lessonId);
    if (module) setCurrentModule(module);

    if (page === 'lesson' && lessonId !== null && lessonId !== undefined) {
      navigate(`/lesson/${lessonId}`);
      return;
    }

    if (page === 'exercise' && lessonId !== null && lessonId !== undefined) {
      navigate(`/exercise/${lessonId}`);
      return;
    }

    // A lesson's story stage. Its address was /mini-game/:lessonId until the
    // picture mini game took /mini-game (2026-12-10).
    if (page === 'mini-game' && lessonId !== null && lessonId !== undefined) {
      navigate(`/story/${lessonId}`);
      return;
    }

    const routeMap = {
      'learn': '/learn',
      'lesson': '/lesson',
      'exercise': '/exercise',
      'mini-game': '/mini-game',
      'challenge': '/challenge',
      'promotion-exam': '/promotion-exam',
      'shop': '/shop',
      'login': '/login',
      'simulation': '/learn', // Legacy entry now lands on learning.
    };
    navigate(routeMap[page] || `/${page}`);
  };

  // Game pages render the shared navbar themselves to supply mode tools and
  // guard navigation while a match is active. Locked routes use the app navbar.
  const isGameRoute = ['/online', '/competitive-arena', '/matchmaking'].includes(location.pathname);
  const isSimulationMode = isGameRoute && canEnterGameModes(user);
  const isAdminRoute = location.pathname === '/admin' || location.pathname.startsWith('/admin/');
  const hideNavbar = location.pathname === '/login' || isAdminRoute || notFoundShown;
  const isLearningRoute = ['/learn', '/lesson', '/exercise', '/story', '/mini-game', '/challenge', '/debug', '/promotion-exam']
    .some(route => location.pathname === route || location.pathname.startsWith(`${route}/`));
  // Fixed-height pages whose panels scroll inside themselves. The picture mini game
  // (/mini-game) is not one: its list and play page are taller than the screen and
  // scroll as a normal page (it was here for the story stage, now at /story).
  const isCodingWorkspace = ['/exercise', '/story', '/challenge', '/debug', '/promotion-exam']
    .some(route => location.pathname.startsWith(route));
  const isPictureGame = location.pathname === '/mini-game' || location.pathname.startsWith('/mini-game/');
  // These pages have no full-screen wrapper of their own, so the page area
  // carries the shop theme's background art for them (index.css .app-theme-art).
  const themeArtOnPageArea = isPictureGame || ['/debug', '/challenge', '/exercise', '/story'].some(route => location.pathname.startsWith(route));
  // No falling leaves or snow over the code, its output or a lesson quiz
  // (UI review 2026-11-18); the theme's background art stays.
  usePauseThemeScene(isCodingWorkspace || isPictureGame || location.pathname.startsWith('/lesson') || notFoundShown);
  // Lessons / Debug Lab / Challenge / Mini game, shown as the header's second row on every
  // learning page - the coding pages included (สิ่งที่ต้องแก้ไข.md ข้อ 4).
  const learningSubnav = isLearningRoute ? [
    { path: '/learn', label: t('navbar.learn'), icon: BookOpen,
      active: !['/debug', '/challenge', '/mini-game'].some(route => location.pathname.startsWith(route)) },
    { path: '/debug', label: t('navbar.debug'), icon: FlaskConical, active: location.pathname.startsWith('/debug') },
    { path: '/challenge', label: t('navbar.challenge'), icon: Target, active: location.pathname.startsWith('/challenge') },
    { path: '/mini-game', label: t('navbar.miniGame'), icon: Palette, active: location.pathname.startsWith('/mini-game') },
  ] : undefined;
  const isAdminUser = user?.role === 'admin';
  const guard = (kind, element) => {
    const access = accessForRoute({ ready: authReady, user, kind });
    if (access === 'waiting') return <SkeletonLoading variant={kind === 'admin' ? 'dashboard' : 'cards'} label={t('app.checkingSession')} className="mx-auto max-w-6xl p-6" />;
    if (access === 'login') {
      const from = location.pathname + location.search + location.hash;
      return <Navigate to={loginUrlFor(from)} state={{ from }} replace />;
    }
    if (access === 'admin') return <Navigate to="/admin/dashboard" replace />;
    if (access === 'learn') return <Navigate to="/learn" replace />;
    if (access === 'locked') return <GameModeLocked user={user} />;
    return element;
  };
  const requireStudent = element => guard('student', element);
  const requireAdmin = element => guard('admin', element);
  const requireGameModeRank = element => guard('game', element);

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-hidden bg-transparent text-slate-800 font-sans transition-colors duration-300 relative">
      {authError && <div role="alert" className="relative z-50 bg-rose-50 p-4 text-center text-sm text-rose-700">{authError.startsWith(I18N_KEY_PREFIX) ? t(authError.slice(I18N_KEY_PREFIX.length)) : authError} <button className="underline" onClick={() => window.location.reload()}>{t('app.retry')}</button></div>}
      <MouseEffectLayer user={user} />
      <ThemeSceneLayer />
      <AchievementUnlockPopup user={user} pathname={location.pathname} onUserRefresh={refreshUserProfile} />
      <ToastHost />
      <TheInfiniteGrid>
        {!hideNavbar && !isSimulationMode && (
          <ModeEntryHeader mode={isLearningRoute ? 'learn' : undefined} user={user} pending={!authReady} onLogout={handleLogout} subnav={learningSubnav} />
        )}

        {/* Lumi's menu-bar tour: opens by itself on a new player's first visit
            to /learn, and from the header's "?" on any page without its own.
            Keyed by route so moving to another page ends it unrecorded. */}
        {user && !hideNavbar && (
          <TourHost key={location.pathname} tourId="app-overview" user={user} autoStart={location.pathname === '/learn'} fallback />
        )}

        {/* The page area is the document's one <main> landmark (audit P2 #10);
            only 2 of 11 student pages had one. Admin pages carry their own. */}
        <PageArea as={isAdminRoute ? 'div' : 'main'} id={isAdminRoute ? undefined : 'main-content'} className={isAdminRoute
          ? 'min-h-screen bg-pysim-surface text-pysim-on-surface'
          : isSimulationMode || hideNavbar
          ? 'min-h-screen'
          : `${isCodingWorkspace
            ? 'app-coding-workspace box-border overflow-hidden p-4'
            : 'app-page-content pb-8'}${themeArtOnPageArea ? ' app-theme-art' : ''}`}>
            <Suspense fallback={<SkeletonLoading variant="cards" label={t('app.loadingPage')} className="mx-auto max-w-6xl p-6" />}>
              <Routes location={location}>
                <Route path="/" element={
                  authReady
                    ? <Navigate to={isAuthenticated ? (isAdminUser ? "/admin/dashboard" : "/learn") : "/login"} replace />
                    : <SkeletonLoading variant="cards" label={t('app.checkingSession')} className="mx-auto max-w-6xl p-6" />
                } />
                <Route
                  path="/shop"
                  element={requireStudent(<ShopPage />)}
                />
                <Route
                  path="/login"
                  element={
                    !authReady
                      ? <SkeletonLoading variant="form" label={t('app.checkingSession')} className="mx-auto max-w-xl p-6" />
                      : leavesLoginPage({ user, recovery: isRecovery(), oauthReturn: isOAuthReturn() })
                      ? <Navigate to={returnDestination(location) || (isAdminUser ? "/admin/dashboard" : "/learn")} replace />
                      : <FriendLogin onLoginSuccess={handleLoginSuccess} sessionUser={user} />
                  }
                />

                <Route path="/supabase-test" element={requireAdmin(<SupabaseConnectionTest />)} />
                {/* Friend's Learning Pages */}
                <Route path="/learn" element={
                  requireStudent(<div data-mode-transition-content><LearningPage onNavigate={handleNavigate} user={user} /></div>)
                } />
                <Route path="/lesson" element={requireStudent(<Navigate to="/learn" replace />)} />
                <Route path="/lesson/:lessonId" element={
                  requireStudent(
                    <LessonPage
                      lessonId={currentLessonId}
                      module={currentModule}
                      onNavigate={handleNavigate}
                      user={user}
                    />
                  )
                } />
                <Route path="/exercise" element={requireStudent(<Navigate to="/learn" replace />)} />
                <Route path="/exercise/:lessonId" element={
                  requireStudent(
                    <ExercisePage
                      lessonId={currentLessonId}
                      onNavigate={handleNavigate}
                      user={user}
                      onUserRefresh={refreshUserProfile}
                    />
                  )
                } />
                <Route path="/mini-game" element={requireStudent(<MiniGameHub />)} />
                <Route path="/mini-game/picture" element={requireStudent(<PixelthonHome />)} />
                <Route path="/mini-game/picture/levels" element={
                  requireStudent(<PicturePuzzlePage user={user} onUserRefresh={refreshUserProfile} view="levels" />)
                } />
                <Route path="/mini-game/picture/online" element={
                  requireStudent(<PicturePuzzlePage user={user} onUserRefresh={refreshUserProfile} view="online" />)
                } />
                <Route path="/mini-game/picture/create" element={requireStudent(<PixelthonCreate />)} />
                <Route path="/mini-game/play/:puzzleId" element={
                  requireStudent(<PicturePuzzlePage user={user} onUserRefresh={refreshUserProfile} />)
                } />
                <Route path="/mini-game/creations/:creationId" element={
                  requireStudent(<PicturePuzzlePage user={user} onUserRefresh={refreshUserProfile} kind="creation" />)
                } />
                <Route path="/mini-game/:lessonId" element={<StoryStageRedirect />} />
                <Route path="/story/:lessonId" element={
                  requireStudent(
                    <MiNi_Game
                      lessonId={currentLessonId}
                      onNavigate={handleNavigate}
                      user={user}
                      onUserRefresh={refreshUserProfile}
                    />
                  )
                } />
                <Route path="/debug" element={
                  requireStudent(<AiTaskPage mode="exercise" user={user} onUserRefresh={refreshUserProfile} />)
                } />
                <Route path="/challenge" element={
                  requireStudent(<ChallengePage onNavigate={handleNavigate} user={user} onUserRefresh={refreshUserProfile} />)
                } />
                <Route path="/promotion-exam" element={
                  requireStudent(<PromotionExamPage user={user} onUserRefresh={refreshUserProfile} onNavigate={handleNavigate} />)
                } />

                {/* Student pages and direct mode routes */}
                <Route path="/profile" element={requireStudent(<ProfilePage key={location.pathname} user={user} />)} />
                {/* Before /profile/:userId would take it as a user id; React Router ranks the static path first anyway. */}
                <Route path="/profile/appearance" element={requireStudent(<AppearancePage onUserRefresh={refreshUserProfile} />)} />
                <Route path="/profile/:userId" element={requireStudent(<ProfilePage key={location.pathname} user={user} />)} />
                <Route path="/menu" element={requireStudent(<Navigate to="/learn" replace />)} />
                <Route path="/achievements" element={requireStudent(<Achievements user={user} />)} />
                <Route path="/leaderboard" element={requireStudent(<LeaderboardPage user={user} />)} />
                <Route path="/online" element={requireGameModeRank(<CompetitiveArena user={user} onLogout={handleLogout} onUserUpdate={syncUserToState} />)} />
                {/* Person 2 reached the Competitive Arena at /competitive-arena on their
                    branch; kept as a second path so links and bookmarks from there
                    still land, rather than renaming /online out from under ours. */}
                <Route path="/competitive-arena" element={requireGameModeRank(<CompetitiveArena user={user} onLogout={handleLogout} onUserUpdate={syncUserToState} />)} />
                <Route path="/matchmaking" element={requireGameModeRank(<ArcadeBattleRoyale user={user} onLogout={handleLogout} />)} />
                <Route path="/matchmaking/history" element={requireGameModeRank(<ArcadeHistoryPage user={user} />)} />
                <Route
                  path="/admin/dashboard"
                  element={requireAdmin(<Dashboard />)}
                />
                <Route
                  path="/admin/manage-account"
                  element={requireAdmin(<ManageAccount />)}
                />
                <Route
                  path="/admin/theme"
                  element={requireAdmin(<ThemePage />)}
                />
                <Route
                    path="/admin/student-progress"
                    element={requireAdmin(<StudentProgressPage />)}
                  />
                  <Route
                    path="/admin/add-lesson/*"
                  element={requireAdmin(<AddLesson />)}
                />
                <Route
                  path="/admin/leaderboard"
                  element={requireAdmin(<Leaderboard />)}
                />
                <Route
                  path="/admin/competitive-challenge"
                  element={requireAdmin(<CompetitiveChallengePage />)}
                />
                {/* Any other address (bug report M5: it showed a blank page). Open
                    to everyone, signed in or not, with no menu bar; "/" then sends
                    each to their home. */}
                <Route path="*" element={<NotFoundPage onShown={setNotFoundShown} />} />
              </Routes>
            </Suspense>
        </PageArea>

      </TheInfiniteGrid>
    </div>
  );
}

