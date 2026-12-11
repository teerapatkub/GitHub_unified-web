import CompetitiveGenerator from '../components/CompetitiveGenerator';
import usePauseThemeScene from '../fx/usePauseThemeScene.js';
import { useState, useEffect, useRef, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { pickLocalized } from '../utils/problemText.js';
import { 
  Trophy, 
  BookOpen, 
  User, 
  ArrowLeft,
  CalendarDays,
  Mail,
  Play,
  Send,
  Plus,
  PlusCircle,
  Clock,
  Award,
  CheckCircle,
  XCircle,
  AlertCircle,
  PanelRight,
  Gauge,
  ShieldCheck,
  Sparkles,
  ListChecks,
  Trash2,
  ShoppingBag,
  Flame,
  X,
  Check
} from 'lucide-react';
import { motion as Motion, AnimatePresence } from 'framer-motion';
import Editor from '@monaco-editor/react';
import { EDITOR_FONT_FAMILY } from '../utils/editorFont.js';
import { requestJson } from '../config/api-client.js';
import ModeEntryHeader from '../components/ModeEntryHeader';
import TourHost from '../components/tour/TourHost.jsx';
import SkeletonLoading from '../components/ui/Skeleton.jsx';
import { toast } from '../components/ui/toast.js';
import InlineCodeText from '../components/ui/InlineCodeText.jsx';

const scoringRubric = [
  { key: 'correctness', weight: 50, icon: ShieldCheck, color: 'text-emerald-600', bg: 'bg-emerald-50' },
  { key: 'complexity', weight: 20, icon: Gauge, color: 'text-blue-600', bg: 'bg-blue-50' },
  { key: 'cleanCode', weight: 30, icon: Sparkles, color: 'text-violet-600', bg: 'bg-violet-50' },
];

const defaultPostTestCases = [
  { input: '', expected: '' },
];

const MAX_TOPICS = 3; // matches the server's MAX_TOPICS (competitiveAi.js)

// category is the topic id sent to the server and stays as is; guide is a key
// translated at render.
const challengeTemplates = [
  { category: 'Loop', guide: 'competitiveArena.guide.loop' },
  { category: 'If-Else', guide: 'competitiveArena.guide.ifElse' },
  { category: 'List', guide: 'competitiveArena.guide.list' },
  { category: 'String', guide: 'competitiveArena.guide.string' },
  { category: 'Function', guide: 'competitiveArena.guide.function' },
  { category: 'Nested Loop', guide: 'competitiveArena.guide.nestedLoop' },
  { category: 'Dictionary', guide: 'competitiveArena.guide.dictionary' },
  { category: 'Math', guide: 'competitiveArena.guide.math' },
];

const challengeScopeMeta = {
  daily: {
    labelKey: 'competitiveArena.scope.daily',
    className: 'bg-sky-50 text-sky-700 border-sky-100',
    icon: CalendarDays,
  },
  weekly: {
    labelKey: 'competitiveArena.scope.weekly',
    className: 'bg-orange-50 text-orange-700 border-orange-100',
    icon: Flame,
  },
};

const getChallengeScopeMeta = (challenge) => (
  challengeScopeMeta[String(challenge?.challenge_scope || '').toLowerCase()] || null
);

const getInputLines = (value) => String(value ?? '').split(/\r?\n/);

// Console lines are kept as { k, o } (key and options) and translated when
// drawn, so the console follows a language switch. { raw } is text from the server.
const msg = (k, o) => ({ k: `competitiveArena.console.${k}`, o });

const buildScoreLine = (scoreBreakdown) => {
  if (!scoreBreakdown) return msg('rubricPending');
  return msg('scoreLine', {
    correctness: scoreBreakdown.correctness,
    efficiency: scoreBreakdown.complexity,
    clean: scoreBreakdown.cleanCode,
    speed: scoreBreakdown.speedBonus || 0,
  });
};

const buildAiReviewLine = (scoreBreakdown) => {
  if (!scoreBreakdown) return null;
  if (scoreBreakdown.aiReviewed) {
    return scoreBreakdown.aiApproved ? msg('aiApproved') : msg('aiNeedsFix');
  }
  if (scoreBreakdown.aiUnavailable) return msg('aiUnavailable');
  return null;
};

const parseChallengeTestCases = (challenge) => {
  if (!challenge?.test_cases) return [];
  if (Array.isArray(challenge.test_cases)) return challenge.test_cases;
  try {
    const parsed = JSON.parse(challenge.test_cases);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const buildStarterCode = () => '';

const getInitialEditorCode = (challenge) => {
  const code = String(challenge?.code_state || '');
  if (code.includes('# Read input with input(), then print the answer.') && code.includes('# Example:')) {
    return '';
  }
  return code || buildStarterCode();
};

const getAcceptedAtTime = (acceptedAtValue, nowValue = Date.now()) => {
  const parsed = acceptedAtValue ? new Date(acceptedAtValue).getTime() : NaN;
  if (!Number.isFinite(parsed)) return NaN;
  if (parsed <= nowValue + 1000) return parsed;

  const timezoneAdjusted = parsed + new Date().getTimezoneOffset() * 60000;
  if (Number.isFinite(timezoneAdjusted) && timezoneAdjusted <= nowValue + 1000) {
    return timezoneAdjusted;
  }

  return nowValue;
};

const getRemainingSeconds = (challenge, nowValue = Date.now()) => {
  if (!challenge || Number(challenge.is_test) === 1) return null;
  const timeLimit = Number(challenge.time_limit || 0);
  if (!timeLimit) return null;
  const acceptedAt = getAcceptedAtTime(challenge.accepted_at, nowValue);
  if (!Number.isFinite(acceptedAt)) return timeLimit;
  const elapsed = Math.max(0, Math.floor((nowValue - acceptedAt) / 1000));
  return Math.max(0, timeLimit - elapsed);
};

const formatRemainingTime = (seconds, t) => {
  if (seconds == null) return t('competitiveArena.time.noLimit');
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
};

const formatChallengeTimeLimit = (seconds, t) => {
  const totalSeconds = Number(seconds || 0);
  if (!totalSeconds) return t('competitiveArena.time.noLimit');
  if (totalSeconds < 3600) return t('competitiveArena.time.min', { n: Math.round(totalSeconds / 60) });
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.round((totalSeconds % 3600) / 60);
  return minutes > 0 ? t('competitiveArena.time.hourMin', { h: hours, m: minutes }) : t('competitiveArena.time.hour', { h: hours });
};

const formatChallengeExpiresAt = (value, language) => {
  if (!value) return '';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  // A date in another year says which year (bug report L7).
  const otherYear = date.getFullYear() !== new Date().getFullYear();
  return new Intl.DateTimeFormat(language === 'th' ? 'th-TH' : 'en-US', {
    ...(otherYear ? { year: 'numeric' } : {}),
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
};

const getCreatorBonus = (challenge, userId) => {
  const creatorId = Number(challenge?.created_by || 0);
  const reward = Number(challenge?.reward || 0);
  if (!creatorId || creatorId === Number(userId) || reward <= 0) return 0;
  if (String(challenge?.creator_role || '').toLowerCase() === 'admin') return 0;
  return Math.max(10, Math.round(reward * 0.15));
};

const getLoadErrorKey = (error, fallback) => {
  if (error?.kind === 'unauthorized') return 'apiUnauthorized';
  if (error?.kind === 'server') return 'apiServerError';
  if (error?.kind === 'network') return 'apiNetworkError';
  return fallback;
};

export default function CompetitiveArena({ user, onLogout, onUserUpdate }) {
  const { t, i18n } = useTranslation();

  // States for Challenges Feed
  const [challenges, setChallenges] = useState([]);
  const [feedError, setFeedError] = useState('');
  const [feedLoaded, setFeedLoaded] = useState(false);
  const [actionError, setActionError] = useState('');

  // Mailbox States
  const [mailboxOpen, setMailboxOpen] = useState(false);
  const [mailbox, setMailbox] = useState([]);
  const [mailboxLoading, setMailboxLoading] = useState(true);
  const [unreadCount, setUnreadCount] = useState(0);
  const [mailboxError, setMailboxError] = useState('');

  // Editor Workspace Drawer States
  const [isEditorOpen, setIsEditorOpen] = useState(false);
  // No theme scene over the code editor (UI review 2026-11-18).
  usePauseThemeScene(isEditorOpen);
  const [activeTabs, setActiveTabs] = useState([]); // Array of challenge objects
  const [activeTabId, setActiveTabId] = useState(null);
  const [editorCode, setEditorCode] = useState("");
  // { sep, lines } of descriptors from msg() or { raw }, drawn through t() below.
  const [consoleOutput, setConsoleOutput] = useState(null);
  const say = (...lines) => setConsoleOutput({ sep: '\n', lines });
  const [saveStatus, setSaveStatus] = useState(""); // saving, saved
  
  // Post Challenge Form States
  const [showPostForm, setShowPostForm] = useState(false);
  const [postTitle, setPostTitle] = useState("");
  const [postDesc, setPostDesc] = useState("");
  const [postReward, setPostReward] = useState(300);
  const [postTimeLimit, setPostTimeLimit] = useState(300);
  // Posts left today and the allowed ranges, from the server (3 a day for a
  // player; see server/competitivePosting.js). Null until loaded.
  const [postQuota, setPostQuota] = useState(null);
  const [postError, setPostError] = useState('');
  const [postTestCases, setPostTestCases] = useState(defaultPostTestCases);
  // Lesson topics for "Generated โจทย์": up to MAX_TOPICS together, e.g.
  // List + Loop (fix list item 5). They only steer generation - nothing about
  // them is posted - so changing them leaves the form as it is.
  const [selectedTopics, setSelectedTopics] = useState([challengeTemplates[0].category]);
  const [topicLimitHit, setTopicLimitHit] = useState(false);
  const [isRunningTests, setIsRunningTests] = useState(false);
  const [now, setNow] = useState(Date.now());

  const activeChallenge = activeTabs.find(tab => tab.challenge_id === activeTabId);
  const remainingSeconds = getRemainingSeconds(activeChallenge, now);
  const isActiveExpired = remainingSeconds === 0;

  // Localization Helpers to prevent language mixing in UI
  //
  // Challenges now carry title_en/description_en from the problem bank, so the
  // English text comes from the database rather than from the two hard-coded
  // special cases below. Those stay for the Thai direction: the two test
  // challenges were authored in English, so `c.title` is already English and
  // there is no Thai column to fall back to.
  const testChallengeTitle = (title) => {
    if (title.includes("Hello World")) return t('competitiveArena.testChallenge.helloTitle');
    if (title.includes("Number Adder")) return t('competitiveArena.testChallenge.adderTitle');
    return title;
  };

  const getLocalizedTitle = (c) => {
    if (i18n.language !== 'th') {
      const en = String(c.title_en || '').trim();
      if (en) return en;
    }
    if (Number(c.is_test) === 1) return testChallengeTitle(c.title);
    return c.title;
  };

  const getLocalizedDesc = (c) => {
    if (i18n.language !== 'th') {
      const en = String(c.description_en || '').trim();
      if (en) return en;
    }
    if (Number(c.is_test) === 1) {
      if (c.title.includes("Hello World")) return t('competitiveArena.testChallenge.helloDesc');
      if (c.title.includes("Number Adder")) return t('competitiveArena.testChallenge.adderDesc');
    }
    return c.description;
  };

  const getLocalizedMailTitle = (mail) => {
    if (mail.title.includes("ผลการประลองโจทย์:")) { // i18n-ignore: matches the server's Thai mail text, not shown
      const challengeTitle = mail.title.replace("ผลการประลองโจทย์: ", ""); // i18n-ignore: matches the server's Thai mail text, not shown
      return t('competitiveArena.mail.title', { title: testChallengeTitle(challengeTitle) });
    }
    // System mail carries both languages (title_en); one an administrator wrote
    // has only its own text, which pickLocalized falls back to.
    return pickLocalized(i18n.language, mail.title_en, mail.title);
  };

  const getLocalizedMailContent = (mail) => {
    if (mail.content.includes("ขอแสดงความยินดี!")) { // i18n-ignore: matches the server's Thai mail text, not shown
      const rankMatch = mail.content.match(/อันดับที่ (\d+)/); // i18n-ignore: matches the server's Thai mail text, not shown
      const coinsMatch = mail.content.match(/จำนวน (\d+) Code Coins/); // i18n-ignore: matches the server's Thai mail text, not shown
      const challengeMatch = mail.content.match(/โจทย์ '([^']+)'/); // i18n-ignore: matches the server's Thai mail text, not shown

      return t('competitiveArena.mail.content', {
        rank: rankMatch ? rankMatch[1] : "1",
        coins: coinsMatch ? coinsMatch[1] : "0",
        title: testChallengeTitle(challengeMatch ? challengeMatch[1] : ""),
      });
    }
    return pickLocalized(i18n.language, mail.content_en, mail.content);
  };

  // Fetch mailbox list
  const fetchMailbox = useCallback(async (userId) => {
    if (!userId) return;
    setMailboxLoading(true);
    try {
      const data = await requestJson(`/api/mailbox/${userId}`);
      if (!Array.isArray(data)) throw new Error('Invalid mailbox response');
      setMailbox(data);
      setUnreadCount(data.filter(m => Number(m.is_read) === 0).length);
      setMailboxError('');
    } catch (e) {
      console.error("Error fetching mailbox:", e);
      setMailboxError('mailboxLoadError');
    } finally {
      setMailboxLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchMailbox(user?.user_id);
  }, [user?.user_id, fetchMailbox]);

  const markMailboxAsRead = async (userId) => {
    if (!userId) return;
    try {
      await requestJson(`/api/mailbox/${userId}/read-all`, { method: 'POST' });
      setUnreadCount(0);
      setMailbox((current) => current.map((mail) => ({ ...mail, is_read: 1 })));
      setMailboxError('');
    } catch (e) {
      console.error("Error marking mailbox as read:", e);
      setMailboxError('mailboxReadError');
    }
  };

  // The feed refresh only opens the first accepted tab when none is open, so it
  // reads the open tab through a ref. Depending on activeTabId itself would
  // refetch the feed every time the player switched tabs.
  const activeTabIdRef = useRef(activeTabId);
  useEffect(() => {
    activeTabIdRef.current = activeTabId;
  }, [activeTabId]);

  // Fetch challenges feed
  const userId = user?.user_id;
  const fetchChallenges = useCallback(async () => {
    if (!userId) return;
    try {
      const data = await requestJson(`/api/competitive/challenges?userId=${encodeURIComponent(userId)}`);
      if (!Array.isArray(data)) throw new Error('Invalid challenges response');
      setChallenges(data);
      setFeedError('');
      setFeedLoaded(true);
      fetchMailbox(userId);
      
      // Update active tabs if they were modified on the backend
      const acceptedChallenges = data.filter(c => Number(c.is_accepted) === 1);
      if (acceptedChallenges.length > 0) {
        setActiveTabs(acceptedChallenges);
        if (!activeTabIdRef.current) {
          activeTabIdRef.current = acceptedChallenges[0].challenge_id;
          setActiveTabId(acceptedChallenges[0].challenge_id);
          setEditorCode(getInitialEditorCode(acceptedChallenges[0]));
        }
      }
    } catch (e) {
      console.error("Error fetching challenges:", e);
      setFeedError(getLoadErrorKey(e, 'feedLoadError'));
      setFeedLoaded(true);
    }
  }, [userId, fetchMailbox]);

  // Keyed on the account id, not the user object: a coin or XP update replaces
  // the object and used to refetch the whole feed. Switching accounts without
  // a reload now refetches, which the old [user] also did but the timeout
  // effect below did not.
  useEffect(() => {
    fetchChallenges();
  }, [fetchChallenges]);

  useEffect(() => {
    if (mailboxOpen && user?.user_id) {
      markMailboxAsRead(user.user_id);
    }
  }, [mailboxOpen, user?.user_id]);

  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    if (isActiveExpired) {
      say(msg('timeUpLost'));
      const syncTimeoutMailbox = async () => {
        await fetchChallenges();
        if (userId) {
          await fetchMailbox(userId);
          setMailboxOpen(true);
        }
      };
      syncTimeoutMailbox();
    }
  }, [isActiveExpired, activeTabId, fetchMailbox, fetchChallenges, userId]);

  // Handle Tab Switch
  const handleTabChange = (challengeId) => {
    if (activeTabId && editorCode) {
      saveDraftCode(activeTabId, editorCode);
    }
    setActiveTabId(challengeId);
    const target = activeTabs.find(t => t.challenge_id === challengeId);
    if (target) {
      setEditorCode(getInitialEditorCode(target));
    }
    setConsoleOutput(null);
  };

  // Debounced auto-save draft code
  const saveTimeoutRef = useRef(null);
  const handleCodeChange = (val) => {
    setEditorCode(val);
    
    setActiveTabs(prev => prev.map(tab => 
      tab.challenge_id === activeTabId ? { ...tab, code_state: val } : tab
    ));

    setSaveStatus("saving");
    if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
    
    saveTimeoutRef.current = setTimeout(() => {
      saveDraftCode(activeTabId, val);
    }, 1000);
  };

  const saveDraftCode = async (challengeId, code) => {
    if (!user || !challengeId) return;
    try {
      await requestJson(`/api/competitive/challenges/${challengeId}/save-draft`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: user.user_id, code })
      });
      setSaveStatus("saved");
      setTimeout(() => setSaveStatus(""), 1500);
    } catch (e) {
      console.error("Failed to save draft:", e);
      setSaveStatus('error');
    }
  };

  // Accept a Challenge
  const handleAcceptChallenge = async (challenge) => {
    if (!user) return;
    try {
      await requestJson(`/api/competitive/challenges/${challenge.challenge_id}/accept`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: user.user_id })
      });
      setActionError('');
      
      await fetchChallenges();
      
      setIsEditorOpen(true);
      setActiveTabId(challenge.challenge_id);
      setActiveTabs(prev => {
        const acceptedChallenge = {
          ...challenge,
          is_accepted: 1,
          accepted_at: challenge.accepted_at || new Date().toISOString(),
          code_state: challenge.code_state || '',
        };
        const exists = prev.some(tab => tab.challenge_id === challenge.challenge_id);
        return exists
          ? prev.map(tab => tab.challenge_id === challenge.challenge_id ? acceptedChallenge : tab)
          : [...prev, acceptedChallenge];
      });
      setEditorCode(getInitialEditorCode(challenge));
    } catch (e) {
      console.error("Error accepting challenge:", e);
      setActionError(getLoadErrorKey(e, 'actionFailed'));
    }
  };

  // Submit Challenge Solution
  const handleSubmitCode = async () => {
    if (!user || !activeTabId) return;
    if (isActiveExpired) {
      say(msg('timeUpZero'));
      return;
    }
    say(msg('submitting'), msg('runningCases'));
    try {
      const res = await requestJson(`/api/competitive/challenges/${activeTabId}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: user.user_id, code: editorCode })
      });
      if (res.success) {
        const creatorBonusLine = Number(res.creatorBonusCoins || 0) > 0
          ? msg('creatorBonus', { coins: res.creatorBonusCoins })
          : null;
        say(
          msg('submitted'),
          msg('tests', { passed: res.passed, total: res.total }),
          msg('finalScore', { score: res.score }),
          msg('rewardMail', { coins: res.rewardCoins || 0 }),
          creatorBonusLine,
          buildAiReviewLine(res.breakdown),
          buildScoreLine(res.breakdown),
          res.feedback ? msg('feedback', { text: res.feedback }) : null,
        );
        await fetchChallenges();
        await fetchMailbox(user.user_id);
        setIsEditorOpen(false);
        setMailboxOpen(true);
      } else {
        say(msg('error', { message: res.error }));
      }
    } catch (error) {
      say({ k: 'competitiveArena.console.error', o: { message: error.detail || error.message || t('competitiveArena.console.connFailed') } });
    }
  };

  const handleRunTests = async () => {
    if (!user || !activeTabId) return;
    if (isActiveExpired) {
      say(msg('timeUpNoRun'));
      return;
    }
    setIsRunningTests(true);
    say(msg('runningServer'));

    try {
      const data = await requestJson(`/api/competitive/challenges/${activeTabId}/run-tests`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: user.user_id, code: editorCode })
      });
      if (!data.success) {
        setConsoleOutput({ sep: '\n', lines: [{ k: 'competitiveArena.console.error', o: { message: data.error || t('competitiveArena.console.runFailed') } }] });
        return;
      }

      setConsoleOutput({
        sep: '\n\n',
        lines: [msg('runComplete', { passed: data.passed, total: data.total }), msg('runNote')],
      });
    } catch (error) {
      say({ k: 'competitiveArena.console.error', o: { message: error.detail || t('competitiveArena.console.runConnFailed') } });
    } finally {
      setIsRunningTests(false);
    }
  };

  // Claim Mail Attachment Reward
  const handleClaimMailReward = async (mail) => {
    if (!user) return;
    try {
      const data = await requestJson(`/api/mailbox/${mail.mail_id}/claim`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: user.user_id })
      });
      if (data.success) {
        fetchMailbox(user.user_id);
        const updatedUser = { ...user, virtual_currency: (user.virtual_currency || 0) + data.claimed_coins };
        onUserUpdate(updatedUser);
      }
    } catch(e) {
      console.error("Error claiming rewards:", e);
      setMailboxError(getLoadErrorKey(e, 'mailboxClaimError'));
    }
  };

  // Force Summary (Instant evaluation for test challenges)
  const handleForceSummary = async (challengeId) => {
    try {
      const data = await requestJson(`/api/competitive/challenges/${challengeId}/force-summary`, {
        method: 'POST'
      });
      if (data.success) {
        toast(t('competitiveArena.summaryDone'), 'success');
        fetchChallenges();
        fetchMailbox(user.user_id);
      }
    } catch(e) {
      console.error("Error forcing challenge summary:", e);
      setActionError(getLoadErrorKey(e, 'actionFailed'));
    }
  };

  // Post a New Challenge from the Feed creator box
  const fetchPostQuota = useCallback(async () => {
    try {
      setPostQuota(await requestJson('/api/competitive/post-quota'));
    } catch {
      // The form still works without it; the server enforces the limit anyway.
    }
  }, []);

  useEffect(() => {
    if (showPostForm) fetchPostQuota();
  }, [showPostForm, fetchPostQuota]);

  const handleCreatePost = async (e) => {
    e.preventDefault();
    if (!postTitle || !postDesc) return;
    setPostError('');
    let normalizedTestCases = postTestCases
      .map((testCase) => ({
        input: String(testCase.input || ''),
        expected: String(testCase.expected || ''),
      }))
      .filter((testCase) => testCase.expected.trim() !== '');

    // The server refuses the same: with one input, printing the answer passes.
    if (new Set(normalizedTestCases.map((testCase) => testCase.input.trim())).size < 2) {
      setPostError(t('competitiveArena.needTwoCases'));
      return;
    }
    
    try {
      await requestJson('/api/competitive/challenges', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: postTitle,
          description: postDesc,
          difficulty: 'Easy',
          reward: postReward,
          time_limit: postTimeLimit,
          created_by: user.user_id,
          test_cases: normalizedTestCases
        })
      });
      
      setPostTitle("");
      setPostDesc("");
      setPostTestCases(defaultPostTestCases);
      setPostReward(300);
      setPostTimeLimit(300);
      setShowPostForm(false);
      setActionError('');
      fetchChallenges();
      fetchPostQuota();
    } catch(e) {
      console.error("Error creating post:", e);
      // The server's own reason (out-of-range reward, daily limit reached) is
      // already in the player's language; anything else gets the general text.
      setPostError(e?.kind === 'http' && e.detail ? e.detail : t(`arena.${getLoadErrorKey(e, 'actionFailed')}`));
      fetchPostQuota();
    }
  };

  const updatePostTestCase = (index, field, value) => {
    setPostTestCases((cases) => cases.map((testCase, caseIndex) => (
      caseIndex === index ? { ...testCase, [field]: value } : testCase
    )));
  };

  const updatePostInputLine = (caseIndex, lineIndex, value) => {
    setPostTestCases((cases) => cases.map((testCase, index) => {
      if (index !== caseIndex) return testCase;
      const lines = getInputLines(testCase.input);
      lines[lineIndex] = value;
      return { ...testCase, input: lines.join('\n') };
    }));
  };

  const addPostInputLine = (caseIndex) => {
    setPostTestCases((cases) => cases.map((testCase, index) => (
      index === caseIndex
        ? { ...testCase, input: [...getInputLines(testCase.input), ''].join('\n') }
        : testCase
    )));
  };

  const removePostInputLine = (caseIndex, lineIndex) => {
    setPostTestCases((cases) => cases.map((testCase, index) => {
      if (index !== caseIndex) return testCase;
      const lines = getInputLines(testCase.input);
      const nextLines = lines.length > 1 ? lines.filter((_, currentIndex) => currentIndex !== lineIndex) : [''];
      return { ...testCase, input: nextLines.join('\n') };
    }));
  };

  const addPostTestCase = () => {
    setPostTestCases((cases) => [...cases, { input: '', expected: '' }]);
  };

  const removePostTestCase = (index) => {
    setPostTestCases((cases) => cases.length > 1 ? cases.filter((_, caseIndex) => caseIndex !== index) : cases);
  };

  // Picking a topic used to wipe the title, description and test cases, so
  // trying a second topic lost what had been written. It no longer touches
  // the form; the last topic cannot be cleared, there is always one.
  const toggleTopic = (category) => {
    setTopicLimitHit(false);
    setSelectedTopics((current) => {
      if (current.includes(category)) {
        return current.length > 1 ? current.filter((item) => item !== category) : current;
      }
      if (current.length >= MAX_TOPICS) {
        setTopicLimitHit(true);
        return current;
      }
      // Keep the list's own order whatever the click order was.
      return challengeTemplates.map((item) => item.category).filter((item) => item === category || current.includes(item));
    });
  };
  const selectedTemplates = challengeTemplates.filter((template) => selectedTopics.includes(template.category));
  const topicLabel = selectedTopics.join(' + ');
  const consoleText = consoleOutput
    ? consoleOutput.lines.filter(Boolean).map((line) => (line.k ? t(line.k, line.o) : line.raw)).join(consoleOutput.sep)
    : '';

  return (
    <div className={`${!isEditorOpen ? 'mode-entry mode-entry--competitive ' : ''}min-h-screen bg-pysim-surface text-slate-800 flex flex-col font-sans antialiased overflow-x-hidden relative`}>
      
      <ModeEntryHeader mode="competitive" user={user} onLogout={onLogout}>
        <button type="button" className="mode-entry-button relative" data-tour="competitive-mailbox" onClick={() => setMailboxOpen(true)} aria-label={`${t('arena.mailboxTitle')} (${unreadCount})`} title={t('arena.mailboxTitle')}>
          <Mail aria-hidden="true" /><span className="app-action-label">{t('arena.mailboxTitle')}</span>
          {unreadCount > 0 && <span className="absolute -right-1 -top-1 rounded-full bg-rose-600 px-1.5 text-label text-white">{unreadCount}</span>}
        </button>
      </ModeEntryHeader>

      {/* Lumi's first-visit tour (Person 3, docs/handoff-to-person-1.md); kept
          off while the editor drawer is open. */}
      <TourHost tourId="competitive-feed" user={user} autoStart={!isEditorOpen && feedLoaded} />

      {/* 2. BODY CONTENT (SPLIT-SCREEN DRAWER LAYOUT) */}
      <div data-mode-transition-content className="mode-entry-feed max-w-6xl mx-auto w-full flex-1 flex relative px-4 pt-6">
        
        {/* LEFT COLUMN: SOCIAL FEED (50% or 100%) */}
        <div className={`transition-all duration-300 flex flex-col items-center overflow-y-auto ${isEditorOpen ? 'w-full md:w-1/2 pr-0 md:pr-4' : 'w-full'}`}>
          <div className="w-full space-y-6">
            
            {/* POST CHALLENGE BOX (like Facebook write post) */}
            {/* The page title, the scoring rule and "post a problem" are one
                card: the title used to be a separate floating chip above it,
                and a "top players" box and a count heading sat between it and
                the problems (UI review 2026-11-18, user's request). The full
                ranking is on the site leaderboard page. */}
            <div className="mode-entry-card bg-white border border-slate-200 rounded-3xl p-5 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
                <div data-tour="competitive-intro" className="flex min-w-0 items-center gap-3">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white">
                    <Trophy className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <h1 className={!isEditorOpen ? "mode-entry-title text-slate-800" : "text-lg font-black text-slate-800"}>{t('competitiveArena.arenaTitle')}</h1>
                    <p className="text-sm font-semibold text-blue-600">{t('competitiveArena.subtitle')}</p>
                  </div>
                </div>
                <div data-tour="competitive-scoring" className="flex flex-wrap gap-2 text-label font-bold text-slate-600">
                  {scoringRubric.map((item) => {
                    const Icon = item.icon;
                    return (
                      <div key={item.key} className={`flex items-center gap-2 rounded-xl px-3 py-2 ${item.bg}`}>
                        <Icon className={`h-3.5 w-3.5 ${item.color}`} aria-hidden="true" />
                        <span>{t(`competitiveArena.rubric.${item.key}`, { weight: item.weight })}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
              <div data-tour="competitive-post" className={`flex flex-wrap items-center justify-between gap-3 pt-4 ${showPostForm ? 'mb-4' : ''}`}>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-800">{t('competitiveArena.postPrompt')}</p>
                  <p className="text-xs text-slate-500">{t('competitiveArena.postHint')}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowPostForm(!showPostForm)}
                  aria-expanded={showPostForm}
                  className="mode-entry-action inline-flex items-center gap-2 rounded-xl border border-blue-200 bg-white px-4 py-2.5 text-sm font-bold text-blue-700 transition-colors hover:bg-blue-50"
                >
                  {showPostForm ? <X className="h-4 w-4" aria-hidden="true" /> : <PlusCircle className="h-4 w-4" aria-hidden="true" />}
                  {showPostForm ? t('competitiveArena.close') : t('arena.postChallenge')}
                </button>
              </div>

              <AnimatePresence>
                {showPostForm && (
                  <Motion.form
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    onSubmit={handleCreatePost}
                    className="space-y-4 pt-2 border-t border-slate-100 overflow-hidden"
                  >
                    <div className="rounded-2xl border border-blue-100 bg-blue-50/50 p-4">
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <p id="topic-picker-label" className="text-label font-black uppercase tracking-widest text-blue-600">{t('competitiveArena.topicLabel')}</p>
                          <p className="mt-1 text-label font-semibold text-slate-500">
                            {t('competitiveArena.topicHint', { max: MAX_TOPICS })}
                          </p>
                        </div>
                        <div className="rounded-xl bg-white px-3 py-2 text-label font-black uppercase tracking-widest text-blue-600 ring-1 ring-blue-100" aria-live="polite">
                          {topicLabel}
                        </div>
                      </div>
                      <div role="group" aria-labelledby="topic-picker-label" className="flex flex-wrap gap-2">
                        {challengeTemplates.map((template) => {
                          const picked = selectedTopics.includes(template.category);
                          return (
                            <button
                              key={template.category}
                              type="button"
                              aria-pressed={picked}
                              onClick={() => toggleTopic(template.category)}
                              className={`inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-label font-black transition-colors ${picked ? 'border-blue-500 bg-blue-600 text-white' : 'border-blue-100 bg-white text-slate-600 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700'}`}
                            >
                              {picked ? <Check className="h-3 w-3" aria-hidden="true" /> : null}
                              {template.category}
                            </button>
                          );
                        })}
                      </div>
                      {topicLimitHit ? (
                        <p role="status" className="mt-2 text-label font-bold text-amber-700">
                          {t('competitiveArena.topicLimit', { max: MAX_TOPICS })}
                        </p>
                      ) : null}
                      <ul className="mt-3 space-y-1 rounded-xl bg-white/80 px-3 py-2 text-label font-semibold leading-relaxed text-slate-500 ring-1 ring-blue-100">
                        {selectedTemplates.map((template) => (
                          <li key={template.category}><span className="font-black text-slate-700">{template.category}:</span> {t(template.guide)}</li>
                        ))}
                      </ul>
                    </div>

                    <CompetitiveGenerator topics={selectedTopics} onApply={draft => {
                      setPostTitle(draft.title); setPostDesc(draft.description); setPostTestCases(draft.testCases);
                      // Drafts from before the server suggested terms have none.
                      if (Number(draft.rewardCoins) > 0) setPostReward(Number(draft.rewardCoins));
                      if (Number(draft.timeLimitSec) > 0) setPostTimeLimit(Number(draft.timeLimitSec));
                    }} />

                    <div>
                      <label className="block text-label font-black uppercase text-slate-400 mb-1">{t('arena.postTitle')}</label>
                      <input 
                        type="text" 
                        required 
                        value={postTitle}
                        onChange={(e) => setPostTitle(e.target.value)}
                        placeholder={t('competitiveArena.titlePlaceholder')}
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-xs text-slate-700 placeholder-slate-400 focus:outline-none focus:border-blue-500 transition-colors"
                      />
                    </div>
                    <div>
                      <label className="block text-label font-black uppercase text-slate-400 mb-1">{t('arena.postDesc')}</label>
                      <textarea 
                        required
                        value={postDesc}
                        onChange={(e) => setPostDesc(e.target.value)}
                        placeholder={t('competitiveArena.descPlaceholder')}
                        rows={3}
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-xs text-slate-700 placeholder-slate-400 focus:outline-none focus:border-blue-500 transition-colors"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="block text-label font-black uppercase text-slate-400 mb-1">{t('arena.rewardCoins')}</label>
                        <input
                          type="number"
                          min={postQuota?.reward?.min ?? 50}
                          max={postQuota?.reward?.max ?? 1000}
                          step={1}
                          required
                          value={postReward}
                          onChange={(e) => setPostReward(Number(e.target.value))}
                          className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-700 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-label font-black uppercase text-slate-400 mb-1">{t('arena.timeRemaining')} (s)</label>
                        <input
                          type="number"
                          min={postQuota?.timeLimit?.min ?? 60}
                          max={postQuota?.timeLimit?.max ?? 7200}
                          step={1}
                          required
                          value={postTimeLimit}
                          onChange={(e) => setPostTimeLimit(Number(e.target.value))}
                          className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-700 focus:outline-none"
                        />
                      </div>
                    </div>

                    <p className="text-label font-semibold text-slate-500">
                      {t('competitiveArena.postRanges', {
                        rewardMin: postQuota?.reward?.min ?? 50,
                        rewardMax: (postQuota?.reward?.max ?? 1000).toLocaleString(),
                        timeMin: postQuota?.timeLimit?.min ?? 60,
                        timeMax: (postQuota?.timeLimit?.max ?? 7200).toLocaleString(),
                      })}
                    </p>

                    <div className="rounded-2xl border border-amber-100 bg-amber-50/70 px-4 py-3 text-label font-bold leading-relaxed text-amber-800">
                      {t('competitiveArena.posterBonusPreview', { n: Math.max(10, Math.round(Number(postReward || 0) * 0.15)) })}
                    </div>

                    <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
                      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex items-center gap-3">
                          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-50 text-blue-600">
                            <ListChecks className="h-5 w-5" />
                          </div>
                          <div>
                            <h3 className="text-lg font-black text-slate-900">{t('competitiveArena.testCasesTitle')}</h3>
                            <p className="mt-0.5 text-xs font-bold text-slate-400">{t('competitiveArena.testCasesHint')}</p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={addPostTestCase}
                          className="inline-flex items-center justify-center gap-2 rounded-2xl bg-white px-5 py-2.5 text-xs font-black text-blue-600 ring-1 ring-slate-200 transition-colors hover:bg-blue-50"
                        >
                          <Plus className="h-4 w-4" />
                          {t('competitiveArena.addCase')}
                        </button>
                      </div>

                      <div className="space-y-4">
                        {postTestCases.map((testCase, index) => (
                          <div key={index} className="rounded-3xl border border-slate-200 bg-slate-50 p-5">
                            <div className="mb-4 flex items-center justify-between gap-3">
                              <div>
                                <p className="text-sm font-black text-slate-900">{t('competitiveArena.caseTitle', { n: index + 1 })}</p>
                                <p className="mt-1 text-xs font-bold text-slate-400">{t('competitiveArena.caseHint')}</p>
                              </div>
                              <button
                                type="button"
                                onClick={() => removePostTestCase(index)}
                                className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-500"
                                title={t('competitiveArena.removeCase')}
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>

                            <div className="grid gap-5 lg:grid-cols-[1fr_0.72fr]">
                              <div className="min-h-[266px] rounded-2xl border border-slate-200 bg-white p-5">
                                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                                  <div>
                                    <p className="text-xs font-black text-blue-600">{t('competitiveArena.input')}</p>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => addPostInputLine(index)}
                                    className="rounded-2xl bg-blue-50 px-4 py-2 text-xs font-black text-blue-600 transition-colors hover:bg-blue-100"
                                  >
                                    {t('competitiveArena.addLine')}
                                  </button>
                                </div>

                                <div className="space-y-2">
                                  {getInputLines(testCase.input).map((line, lineIndex) => (
                                    <div key={lineIndex} className="grid grid-cols-[116px_1fr_auto] items-center gap-2">
                                      <span className="flex h-11 items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 px-3 text-center text-xs font-black text-slate-500">
                                        {t('competitiveArena.lineN', { n: lineIndex + 1 })}
                                      </span>
                                      <input
                                        value={line}
                                        onChange={(event) => updatePostInputLine(index, lineIndex, event.target.value)}
                                        placeholder={t('competitiveArena.inputPlaceholder')}
                                        className="h-11 rounded-2xl border border-slate-200 bg-slate-50 px-4 text-sm font-semibold text-slate-800 outline-none placeholder:text-slate-400 focus:border-blue-500"
                                      />
                                      <button
                                        type="button"
                                        onClick={() => removePostInputLine(index, lineIndex)}
                                        className="flex h-11 w-11 items-center justify-center rounded-2xl text-slate-300 transition-colors hover:bg-rose-50 hover:text-rose-500"
                                        title={t('competitiveArena.removeLine')}
                                      >
                                        <Trash2 className="h-4 w-4" />
                                      </button>
                                    </div>
                                  ))}
                                </div>
                              </div>

                              <div className="min-h-[266px] rounded-2xl border border-emerald-200 bg-emerald-50 p-5">
                                <label className="block">
                                  <span className="mb-4 block text-xs font-black text-emerald-700">
                                    {t('competitiveArena.expectedOutput')}
                                  </span>
                                  <textarea
                                    rows={6}
                                    required
                                    value={testCase.expected}
                                    onChange={(e) => updatePostTestCase(index, 'expected', e.target.value)}
                                    placeholder={t('competitiveArena.expectedPlaceholder')}
                                    className="min-h-[182px] w-full resize-none rounded-2xl border border-emerald-200 bg-white px-4 py-4 text-sm font-semibold text-slate-800 outline-none placeholder:text-slate-400 focus:border-emerald-400"
                                  />
                                </label>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {postError && (
                      <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">{postError}</div>
                    )}

                    {postQuota && !postQuota.unlimited && (
                      <p className={`text-center text-xs font-bold ${postQuota.remaining > 0 ? 'text-slate-500' : 'text-red-600'}`}>
                        {postQuota.remaining > 0
                          ? t('competitiveArena.postsLeftToday', { remaining: postQuota.remaining, limit: postQuota.limit })
                          : t('competitiveArena.postsUsedUp', { limit: postQuota.limit })}
                      </p>
                    )}

                    <button
                      type="submit"
                      disabled={postQuota != null && !postQuota.unlimited && postQuota.remaining <= 0}
                      className="w-full flex items-center justify-center space-x-2 py-3 bg-blue-600 hover:bg-blue-500 active:scale-[0.98] text-white rounded-xl font-bold text-xs tracking-wider uppercase transition-all shadow-md shadow-blue-500/10 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:shadow-none disabled:active:scale-100"
                    >
                      <PlusCircle className="h-4 w-4" />
                      <span>{t('arena.postSubmit')}</span>
                    </button>
                  </Motion.form>
                )}
              </AnimatePresence>
            </div>

            {actionError && <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 px-5 py-3 text-sm font-semibold text-red-700">{t(`arena.${actionError}`)}</div>}
            {/* FEED ACTIVE POSTS LIST */}
            {!feedLoaded ? (
              <SkeletonLoading variant="list" label={t('arena.feedLoading')} />
            ) : feedError ? (
              <div role="alert" className="mode-entry-card rounded-3xl border border-red-200 bg-red-50 p-8 text-center text-sm font-semibold text-red-700">
                {t(`arena.${feedError}`)} <button type="button" className="underline" onClick={fetchChallenges}>{t('arena.retry')}</button>
              </div>
            ) : challenges.length === 0 ? (
              <div className="mode-entry-card bg-white border border-slate-200 rounded-3xl p-12 text-center text-slate-400 text-xs font-bold">
                {t('arena.noActiveChallenges')}
              </div>
            ) : (
              challenges.map((c) => {
                const testCases = parseChallengeTestCases(c);
                const creatorBonus = getCreatorBonus(c, user?.user_id);
                const scopeMeta = getChallengeScopeMeta(c);
                const ScopeIcon = scopeMeta?.icon;
                return (
                  <div key={c.challenge_id} data-tour="competitive-card" className="mode-entry-card bg-white border border-slate-200 rounded-3xl shadow-sm overflow-hidden hover:border-slate-300 transition-colors">
                    
                    {/* Post Author header */}
                    <div className="p-5 flex justify-between items-center border-b border-slate-100">
                      <div className="flex items-center space-x-3">
                        <div className="w-9 h-9 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-center text-slate-400">
                          <User className="h-4 w-4" />
                        </div>
                        <div>
                          <span className="block text-xs font-bold text-slate-700">{c.creator_name}</span>
                          <span className="block text-label text-slate-500 font-semibold">
                            {t('competitiveArena.card.challenge')} #{c.challenge_id} • {c.is_test ? t('competitiveArena.card.sourceTest') : String(c.creator_role || '').toLowerCase() === 'admin' ? t('competitiveArena.card.sourceAdmin') : t('competitiveArena.card.sourcePlayer')}
                          </span>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center justify-end gap-2 text-label font-black uppercase">
                        {scopeMeta && ScopeIcon && (
                          <span className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 ${scopeMeta.className}`}>
                            <ScopeIcon className="h-3 w-3" />
                            {t(scopeMeta.labelKey)}
                          </span>
                        )}
                        <span className="rounded-full bg-blue-50 px-3 py-1 text-blue-600">
                          {t('competitiveArena.card.accepted', { n: Number(c.active_count || 0) })}
                        </span>
                        <span className="rounded-full bg-emerald-50 px-3 py-1 text-emerald-700">
                          {t('competitiveArena.card.submitted', { n: Number(c.submission_count || 0) })}
                        </span>
                      </div>
                    </div>

                    {/* Challenge contents */}
                    <div className="p-5 space-y-4">
                      <h3 className="text-sm font-black text-slate-800">{getLocalizedTitle(c)}</h3>
                      <p className="text-xs text-slate-500 leading-relaxed font-medium whitespace-pre-wrap"><InlineCodeText text={getLocalizedDesc(c)} /></p>
                      
                      <div className="flex items-center space-x-6 text-label text-slate-500 font-bold">
                        <span className="flex items-center space-x-1">
                          <Award className="h-3.5 w-3.5 text-yellow-500" />
                          <span className="text-slate-600">{c.reward} {t('competitiveArena.card.coins')}</span>
                        </span>
                        
                        <span className="flex items-center space-x-1">
                          <Clock className="h-3.5 w-3.5 text-blue-500" />
                          <span className="text-slate-600">
                            {c.is_test ? t('arena.unlimitedTime') : `${t('arena.timeRemaining')}: ${formatChallengeTimeLimit(c.time_limit, t)}`}
                          </span>
                        </span>
                        {/* A test challenge never closes (its date is set far ahead), so
                            it shows only "no time limit" (bug report L7). */}
                        {c.expires_at && Number(c.is_test) !== 1 && (
                          <span className="flex items-center space-x-1">
                            <CalendarDays className="h-3.5 w-3.5 text-violet-500" />
                            <span className="text-slate-600">
                              {t('competitiveArena.card.closes')} {formatChallengeExpiresAt(c.expires_at, i18n.language)}
                            </span>
                          </span>
                        )}
                        {creatorBonus > 0 && (
                          <span className="flex items-center space-x-1">
                            <Sparkles className="h-3.5 w-3.5 text-amber-500" />
                            <span className="text-amber-700">
                              {t('competitiveArena.card.posterBonus', { n: creatorBonus })}
                            </span>
                          </span>
                        )}
                      </div>
                      {testCases.length > 0 && (
                        <div className="rounded-2xl border border-blue-100 bg-blue-50/60 p-3">
                          <div className="mb-2 flex items-center gap-2 text-label font-black uppercase tracking-widest text-blue-600">
                            <ListChecks className="h-3.5 w-3.5" />
                            {t('competitiveArena.card.caseCount', { n: testCases.length })}
                          </div>
                          <div className="grid gap-2 md:grid-cols-2">
                            {testCases.slice(0, 2).map((testCase, index) => (
                              <div key={index} className="rounded-xl bg-white/80 p-3 text-label font-semibold text-slate-500 ring-1 ring-blue-100">
                                <div className="mb-1 text-slate-400">{t('competitiveArena.card.caseN', { n: index + 1 })}</div>
                                <div className="truncate">{t('competitiveArena.card.inputShort')}: {testCase.input || t('competitiveArena.card.empty')}</div>
                                <div className="truncate">{t('competitiveArena.card.expectedShort')}: {testCase.expected || testCase.output || t('competitiveArena.card.empty')}</div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Engagement bar (Accept Challenge, active solvers count, no comments) */}
                    <div className="px-5 py-3.5 bg-slate-50/50 border-t border-slate-100 flex justify-between items-center flex-wrap gap-4">
                      
                      <div className="flex items-center space-x-3">
                        {/* ACCEPT CHALLENGE / ACCEPTED BUTTON */}
                        {c.created_by != null && Number(c.created_by) === Number(user?.user_id) ? (
                          // The server refuses your own challenge (the reward is paid by the
                          // system, so solving it would be paying yourself).
                          <div className="px-4 py-2 bg-slate-100 text-slate-600 border border-slate-200 rounded-xl text-xs font-black select-none">
                            {t('competitiveArena.ownChallenge')}
                          </div>
                        ) : Number(c.is_accepted) === 1 ? (
                          <button 
                            onClick={() => setIsEditorOpen(true)}
                            className="mode-entry-action px-4 py-2 bg-blue-50 hover:bg-blue-100 text-blue-600 border border-blue-100 rounded-xl text-xs font-black flex items-center space-x-1.5 transition-colors"
                          >
                            <Play className="h-3 w-3 fill-blue-600 text-blue-600" />
                            <span>{t('arena.accepted')}</span>
                          </button>
                        ) : Number(c.is_submitted) === 1 && Number(c.is_solved) === 1 && Number(c.is_test) !== 1 ? (
                          <div className="px-4 py-2 bg-emerald-50 text-emerald-600 border border-emerald-100 rounded-xl text-xs font-black flex items-center space-x-1.5 select-none">
                            <CheckCircle className="h-3.5 w-3.5" />
                            <span>{t('arena.submitted')}</span>
                          </div>
                        ) : Number(c.is_submitted) === 1 ? (
                          // Not passed yet, or a test challenge: the server takes
                          // another answer after accepting again (bug report L6).
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-bold text-slate-500">
                              {Number(c.is_solved) === 1 ? t('arena.submitted') : t('competitiveArena.card.notPassedYet')}
                            </span>
                            <button
                              onClick={() => handleAcceptChallenge(c)}
                              className="mode-entry-action px-4 py-2 bg-blue-600 hover:bg-blue-500 active:scale-[0.98] text-white rounded-xl text-xs font-black flex items-center space-x-1.5 transition-all shadow-sm"
                            >
                              <Play className="h-3 w-3 fill-white text-white" />
                              <span>{t('competitiveArena.card.tryAgain')}</span>
                            </button>
                          </div>
                        ) : (
                          <button 
                            onClick={() => handleAcceptChallenge(c)}
                            className="mode-entry-action px-4 py-2 bg-blue-600 hover:bg-blue-500 active:scale-[0.98] text-white rounded-xl text-xs font-black flex items-center space-x-1.5 transition-all shadow-sm"
                          >
                            <Play className="h-3 w-3 fill-white text-white" />
                            <span>{t('arena.acceptChallenge')}</span>
                          </button>
                        )}

                        {/* Ends a test challenge at once. An admin tool: the server only
                            accepts it from an admin (auth middleware, /force-summary),
                            so students no longer see a red button they cannot use. */}
                        {Number(c.is_test) === 1 && user?.role === 'admin' && (
                          <button
                            onClick={() => handleForceSummary(c.challenge_id)}
                            className="px-4 py-2 bg-rose-600 hover:bg-rose-500 active:scale-[0.98] text-white rounded-xl text-xs font-black flex items-center space-x-1 transition-all shadow-sm"
                            title={t('arena.forceSummaryWarning')}
                          >
                            <AlertCircle className="h-3.5 w-3.5" />
                            <span>{t('arena.forceSummary')}</span>
                          </button>
                        )}
                      </div>

                      {/* Solver count */}
                      <div className="flex items-center">
                        <span className="text-label text-slate-500 font-bold">
                          {t('competitiveArena.card.footer', { id: c.challenge_id, active: Number(c.active_count || 0), done: Number(c.submission_count || 0) })}
                        </span>
                      </div>

                    </div>

                  </div>
                );
              })
            )}

          </div>
        </div>

        {/* RIGHT COLUMN: COLLAPSIBLE SPLIT SCREEN MONACO WORKSPACE (50% or 0%) */}
        <AnimatePresence>
          {isEditorOpen && (
            <Motion.div
              initial={{ width: 0, opacity: 0 }}
              animate={{ width: '50%', opacity: 1 }}
              exit={{ width: 0, opacity: 0 }}
              transition={{ duration: 0.3 }}
              className="hidden md:flex flex-col bg-white border border-slate-200 rounded-3xl h-[calc(100dvh-var(--app-navbar-height,132px)-2rem)] sticky top-[calc(var(--app-navbar-height,132px)+1rem)] z-30 overflow-hidden shadow-sm"
            >
              
              {/* Toggle handle button to close drawer */}
              {/* TABS HEADER BAR */}
              <div className="h-12 bg-slate-50 border-b border-slate-200 flex items-center justify-between px-4 overflow-hidden">
                <div className="flex items-center space-x-2 overflow-x-auto pr-2 flex-1 scrollbar-none">
                  {activeTabs.map((tab) => {
                    const isActive = tab.challenge_id === activeTabId;
                    const tabRemaining = getRemainingSeconds(tab, now);
                    const tabExpired = tabRemaining === 0;
                    return (
                      <button
                        key={tab.challenge_id}
                        onClick={() => handleTabChange(tab.challenge_id)}
                        className={`px-4 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center space-x-2 border whitespace-nowrap ${isActive ? 'bg-white text-blue-600 border-slate-200 shadow-sm' : 'bg-slate-100/60 text-slate-500 border-transparent hover:text-slate-600'}`}
                      >
                        <span className="max-w-[120px] truncate">{getLocalizedTitle(tab)}</span>
                        {Number(tab.is_test) === 1 ? (
                          <span className="text-label text-amber-600 font-bold">{t('competitiveArena.time.tabTest')}</span>
                        ) : (
                          <span className={`text-label font-black ${tabExpired ? 'text-rose-600' : 'text-blue-600'}`}>
                            {tabExpired ? t('competitiveArena.time.tabUp') : `(${formatRemainingTime(tabRemaining, t)})`}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {activeTabId && (
                  <div className={`mr-2 rounded-lg px-3 py-1.5 text-label font-black uppercase tracking-widest ${isActiveExpired ? 'bg-rose-50 text-rose-600' : 'bg-blue-50 text-blue-600'}`}>
                    {isActiveExpired ? t('competitiveArena.time.up') : t('competitiveArena.time.remaining', { time: formatRemainingTime(remainingSeconds, t) })}
                  </div>
                )}

                {/* Close Drawer PanelRight Sidebar Toggle button inside editor frame header */}
                <button 
                  onClick={() => setIsEditorOpen(false)}
                  className="p-1.5 rounded-lg hover:bg-slate-200 border border-transparent text-slate-500 hover:text-slate-700 transition-all flex items-center justify-center ml-2"
                  title={t('arena.closeEditor')}
                >
                  <PanelRight className="h-4.5 w-4.5" />
                </button>
              </div>

              {/* EDITOR WORKSPACE VIEW */}
              {activeTabId ? (
                <div className="flex-1 flex flex-col overflow-hidden">
                  
                  {/* Editor view */}
                  <div className="flex-1 flex flex-col relative overflow-hidden bg-white">
                    
                    {/* Draft status */}
                    {saveStatus && (
                      <span className="absolute right-4 top-4 z-40 px-2.5 py-1 rounded bg-slate-50/90 border border-slate-200 text-label font-bold tracking-widest text-slate-400 uppercase select-none shadow-sm">
                        {saveStatus === 'saving' ? t('arena.saving') : saveStatus === 'error' ? t('arena.draftSaveError') : t('arena.saved')}
                      </span>
                    )}

                    <Editor
                      height="100%"
                      defaultLanguage="python"
                      theme="vs-light"
                      value={editorCode}
                      onChange={handleCodeChange}
                      options={{
                        minimap: { enabled: false },
                        readOnly: isActiveExpired,
                        domReadOnly: isActiveExpired,
                        fontSize: 13,
                        lineHeight: 20,
                        fontFamily: EDITOR_FONT_FAMILY,
                        padding: { top: 16 }
                      }}
                    />
                    {isActiveExpired && (
                      <div className="absolute inset-0 z-30 flex items-center justify-center bg-white/70 backdrop-blur-[1px]">
                        <div className="rounded-2xl border border-rose-100 bg-white px-5 py-4 text-center shadow-lg">
                          <p className="text-sm font-black text-rose-600">{t('competitiveArena.overlay.title')}</p>
                          <p className="mt-1 text-xs font-semibold text-slate-500">{t('competitiveArena.overlay.body')}</p>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Test Console Log Output area */}
                  <div className="h-44 bg-slate-50 border-t border-slate-200 flex flex-col">
                    <div className="h-8 border-b border-slate-200 px-4 flex items-center justify-between bg-slate-100/60">
                      <span className="text-label font-black text-slate-400 uppercase tracking-widest">
                        {t('arena.codeOutput')}
                      </span>
                    </div>
                    <textarea
                      readOnly
                      value={consoleText || t('arena.codeOutputPlaceholder')}
                      className="flex-1 bg-slate-50 text-slate-600 px-4 py-3 text-xs font-mono resize-none focus:outline-none placeholder-slate-400"
                    />
                  </div>

                  {/* Workspace Actions */}
                  <div className="h-16 bg-slate-50 border-t border-slate-200 px-6 flex justify-between items-center">
                    <button 
                      onClick={handleRunTests}
                      disabled={isRunningTests || isActiveExpired}
                      className="px-6 py-2.5 bg-white hover:bg-slate-100 text-slate-600 border border-slate-200 rounded-xl text-xs font-black transition-colors shadow-sm disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {isRunningTests ? t('competitiveArena.running') : t('arena.runTests')}
                    </button>
                    
                    <button 
                      onClick={handleSubmitCode}
                      disabled={isActiveExpired}
                      className="px-8 py-2.5 bg-blue-600 hover:bg-blue-500 active:scale-[0.98] text-white rounded-xl text-xs font-black transition-all shadow-md shadow-blue-500/10 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:shadow-none"
                    >
                      {t('arena.submitCode')}
                    </button>
                  </div>

                </div>
              ) : (
                <div className="flex-1 flex flex-col items-center justify-center text-slate-400 font-bold text-xs bg-white">
                  {t('competitiveArena.pickTab')}
                </div>
              )}

            </Motion.div>
          )}
        </AnimatePresence>

        {/* Floating Code Editor drawer toggle button when closed (Antigravity layout style) */}
        {!isEditorOpen && activeTabs.length > 0 && (
          <button 
            onClick={() => setIsEditorOpen(true)}
            className="fixed right-6 bottom-8 bg-blue-600 hover:bg-blue-500 text-white px-5 py-3 rounded-2xl shadow-xl z-40 transition-all hover:scale-105 active:scale-95 flex items-center space-x-2 font-black text-xs uppercase tracking-wider border border-blue-500"
            title={t('arena.openEditor')}
          >
            <PanelRight className="h-4.5 w-4.5" />
            <span>{t('competitiveArena.codeEditor')}</span>
          </button>
        )}

      </div>

      {/* 3. MAILBOX MODAL DRAWER OVERLAY */}
      <AnimatePresence>
        {mailboxOpen && (
          <div className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-sm">
            
            {/* Click outside to close */}
            <div className="flex-1" onClick={() => setMailboxOpen(false)} />

            {/* Mailbox contents sidebar drawer */}
            <Motion.div
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ duration: 0.3, ease: 'easeOut' }}
              className="w-full max-w-md bg-white h-full border-l border-slate-200 shadow-2xl flex flex-col z-55"
            >
              <div className="p-5 border-b border-slate-100 flex justify-between items-center">
                <div className="flex items-center space-x-3">
                  <Mail className="h-5 w-5 text-blue-500" />
                  <h2 className="text-sm font-black text-slate-800 uppercase tracking-widest">{t('arena.mailboxTitle')}</h2>
                </div>
                <button 
                  onClick={() => setMailboxOpen(false)}
                  className="p-2 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-400 hover:text-slate-600"
                >
                  <XCircle className="h-4 w-4" />
                </button>
              </div>

              {/* Message items list */}
              <div className="flex-1 p-5 overflow-y-auto space-y-4 bg-slate-50/50">
                {mailboxLoading ? (
                  <SkeletonLoading variant="list" label={t('arena.mailboxTitle')} />
                ) : mailboxError ? (
                  <div role="alert" className="text-center text-sm font-semibold text-red-700 pt-12">
                    {t(`arena.${mailboxError}`)} <button type="button" className="underline" onClick={() => mailboxError === 'mailboxReadError' ? markMailboxAsRead(user?.user_id) : fetchMailbox(user?.user_id)}>{t('arena.retry')}</button>
                  </div>
                ) : mailbox.length === 0 ? (
                  <div className="text-center text-slate-400 font-bold text-xs pt-12">
                    {t('arena.mailboxEmpty')}
                  </div>
                ) : (
                  mailbox.map((mail) => {
                    const isClaimed = Number(mail.is_claimed) === 1;
                    const hasAttachment = Number(mail.attachment_coins) > 0;
                    
                    return (
                      <div key={mail.mail_id} className={`p-4 rounded-2xl border transition-all ${isClaimed ? 'bg-white/40 border-slate-100' : 'bg-white border-slate-200 shadow-sm'}`}>
                        <div className="flex justify-between items-start mb-2">
                          <span className={`text-xs font-black ${isClaimed ? 'text-slate-400' : 'text-slate-700'}`}>
                            {getLocalizedMailTitle(mail)}
                          </span>
                          <span className="text-label text-slate-500 font-bold">
                            {new Date(mail.created_at).toLocaleDateString(i18n.language === 'th' ? 'th-TH' : 'en-US')}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 font-medium leading-relaxed mb-4">{getLocalizedMailContent(mail)}</p>
                        
                        {hasAttachment && (
                          <div className="flex justify-between items-center pt-3 border-t border-slate-100">
                            <span className="text-xs font-bold text-yellow-600 bg-yellow-50 px-2 py-0.5 rounded border border-yellow-100">+{mail.attachment_coins} {t('competitiveArena.card.coins')}</span>
                            {isClaimed ? (
                              <span className="text-label text-emerald-600 font-black tracking-widest uppercase select-none">{t('arena.claimed')}</span>
                            ) : (
                              <button 
                                onClick={() => handleClaimMailReward(mail)}
                                className="px-4 py-1.5 bg-yellow-500 hover:bg-yellow-400 active:scale-[0.98] text-slate-950 font-black rounded-lg text-label tracking-wider uppercase transition-all shadow-md shadow-yellow-500/10"
                              >
                                {t('arena.claimBtn')}
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>

            </Motion.div>
          </div>
        )}
      </AnimatePresence>

    </div>
  );
}
