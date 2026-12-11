import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { displayCoins, exactCoins } from '../utils/coins.js';
import { BookOpen, CircleHelp, Coins, Gamepad2, Globe, Lock, LogOut, Medal, MoreHorizontal, Palette, Store, Terminal, Trophy } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { assetUrl } from '../config/api.js';
import { canEnterGameModes, GAME_MODE_MIN_LEVEL, levelOf } from '../utils/gameModeAccess.js';
import { requestTour } from '../utils/tourEvents.js';
import './mode-entry.css';

// labelKey: key under modeHeader.modes.* in the translation files
const modes = [
  { id: 'learn', path: '/learn', labelKey: 'learn', icon: BookOpen },
  { id: 'competitive', path: '/online', labelKey: 'competitive', icon: Trophy },
  { id: 'arcade', path: '/matchmaking', labelKey: 'arcade', icon: Gamepad2 },
];

// route -> key under modeHeader.pages.*
const pageLabels = {
  '/shop': 'shop',
  '/leaderboard': 'leaderboard',
  '/profile': 'profile',
  '/profile/appearance': 'appearance',
  '/achievements': 'achievements',
};

// subnav (optional): [{ path, label, icon, active }] - the pages inside the
// current mode (Learning: lessons / Debug Lab / Challenge). It is a row of the
// header, not a bar of its own under it: as a separate bar it sat outside the
// page on the plain grid backdrop, ignored the theme, and was hidden on the
// coding pages, so there was no way back from Debug Lab to the other two.
// `pending`: the session is still being checked, so `user` is not known yet.
// The bar then shows placeholders instead of a level-1, zero-coin player with
// the game modes locked, which flashed for every signed-in player on load.
// The route guards still decide access; this is presentation only.
export default function ModeEntryHeader({ mode, user, children, onNavigate, onLogout, subnav, pending = false }) {
  const { t, i18n } = useTranslation();
  const { pathname } = useLocation();
  const isThai = i18n.language.startsWith('th');
  const headerRef = useRef(null);
  const [height, setHeight] = useState(132);
  // Phones get one row: language, shop, leaderboard and help fold into this
  // menu (Spec 0005 #19). On wider screens the toggle is hidden by CSS and the
  // same buttons sit in the row as before, so there is one copy of each.
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef(null);
  const moreId = useId();
  const waiting = pending && !user;
  const unlocked = waiting || canEnterGameModes(user);
  const currentMode = modes.find((item) => item.id === mode);
  // The full path first (/profile/appearance), then its first segment.
  const pageLabel = pageLabels[pathname] || pageLabels['/' + pathname.split('/')[1]];
  const label = currentMode
    ? t(`modeHeader.modes.${currentMode.labelKey}`)
    : (pageLabel ? t(`modeHeader.pages.${pageLabel}`) : 'PyArena');
  const avatar = assetUrl(user?.avatar?.url);
  const frame = assetUrl(user?.profile_asset_url);
  const profileLabel = t('modeHeader.pages.profile');
  const shopLabel = t('modeHeader.pages.shop');
  const leaderboardLabel = t('modeHeader.pages.leaderboard');
  const helpLabel = t('modeHeader.help');
  const lockMessage = t('modeHeader.lockMessage', { min: GAME_MODE_MIN_LEVEL, level: levelOf(user) });

  // A fixed navbar stays above the document scroll. Its measured spacer also
  // reserves the correct height when mobile actions or locked-mode hints wrap.
  useLayoutEffect(() => {
    const updateHeight = () => {
      const nextHeight = Math.ceil(headerRef.current.getBoundingClientRect().height);
      setHeight(nextHeight);
      document.documentElement.style.setProperty('--app-navbar-height', `${nextHeight}px`);
    };
    updateHeight();
    const observer = new ResizeObserver(updateHeight);
    observer.observe(headerRef.current);
    return () => observer.disconnect();
  }, []);

  // On a phone the sub-menu scrolls sideways and its last tabs start off
  // screen; bring the current page's tab into view so the player can see
  // where they are. Only the menu scrolls, never the page.
  const subnavRef = useRef(null);
  useEffect(() => {
    const nav = subnavRef.current;
    const active = nav?.querySelector('[aria-current="page"]');
    if (!active) return;
    const left = active.offsetLeft - nav.offsetLeft;
    if (left < nav.scrollLeft || left + active.offsetWidth > nav.scrollLeft + nav.clientWidth) {
      nav.scrollLeft = left + active.offsetWidth - nav.clientWidth + 16;
    }
  }, [pathname, subnav]);

  useEffect(() => {
    if (!moreOpen) return undefined;
    const closeOutside = (event) => {
      if (!moreRef.current?.contains(event.target)) setMoreOpen(false);
    };
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, [moreOpen]);

  const handleLink = (event, path) => {
    const menu = event.currentTarget.closest('details');
    if (menu) menu.open = false;
    setMoreOpen(false);
    if (onNavigate) {
      event.preventDefault();
      onNavigate(path);
    }
  };

  return (
    <div className="app-navbar-spacer" style={{ height, flexShrink: 0 }}>
      <header ref={headerRef} className={`mode-entry-header mode-entry--${mode || 'learn'} pysim-theme-navbar`}>
        <div className="mode-entry-header__inner">
          <div className="mode-entry-header__row">
            <Link to="/learn" onClick={(event) => handleLink(event, '/learn')} className="mode-entry-brand" data-tour="nav-brand" aria-label={t('modeHeader.backToLearning')}>
              <span className="mode-entry-brand__mark"><Terminal aria-hidden="true" /></span>
              <span>
                <span className="mode-entry-brand__name">PyArena</span>
                <span className="mode-entry-brand__mode">{label}</span>
              </span>
            </Link>
            <div className="mode-entry-header__actions">
              <details className="app-profile-menu" data-tour="profile" onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.currentTarget.open = false;
                  event.currentTarget.querySelector('summary').focus();
                }
              }}>
                <summary className="mode-entry-button app-profile-trigger" aria-label={profileLabel} title={profileLabel}>
                  <span className="app-profile-avatar">
                    {waiting ? <span className="app-profile-initial mode-entry-placeholder" aria-hidden="true" /> : avatar ? <img src={avatar} alt="" referrerPolicy="no-referrer" className="app-profile-picture" /> : <span className="app-profile-initial">{String(user?.username || '?').trim().charAt(0).toUpperCase()}</span>}
                    {frame && <img src={frame} alt="" className="app-profile-frame" />}
                  </span>
                  {!waiting && <span className="app-profile-name">{user?.username}<small>LV. {levelOf(user)}</small></span>}
                </summary>
                <div className="app-profile-dropdown">
                  <Link to="/profile" onClick={(event) => handleLink(event, '/profile')}>{t('modeHeader.viewProfile')}</Link>
                  <Link to="/profile/appearance" onClick={(event) => handleLink(event, '/profile/appearance')}><Palette aria-hidden="true" />{t('modeHeader.pages.appearance')}</Link>
                  <Link to="/achievements" onClick={(event) => handleLink(event, '/achievements')}><Medal aria-hidden="true" />{t('modeHeader.pages.achievements')}</Link>
                  {onLogout && <button type="button" onClick={(event) => { event.currentTarget.closest('details').open = false; onLogout(); }}><LogOut aria-hidden="true" />{t('modeHeader.logout')}</button>}
                </div>
              </details>
              <div className="mode-entry-balance" data-tour="coins" aria-label={t('modeHeader.coins')} aria-busy={waiting || undefined} title={waiting ? undefined : `${t('modeHeader.coins')}: ${exactCoins(user?.virtual_currency ?? user?.coins ?? 0)}`}>
                <Coins aria-hidden="true" />{waiting ? <span className="mode-entry-placeholder mode-entry-placeholder--coins" aria-hidden="true" /> : <span>{displayCoins(user?.virtual_currency ?? user?.coins ?? 0)}</span>}
              </div>
              {children}
              <div
                ref={moreRef}
                className="mode-entry-more-wrap"
                onKeyDown={(event) => {
                  if (event.key === 'Escape' && moreOpen) {
                    setMoreOpen(false);
                    moreRef.current.querySelector('.mode-entry-more-toggle')?.focus();
                  }
                }}
              >
              <button
                type="button"
                className="mode-entry-button mode-entry-more-toggle"
                data-tour="more-menu"
                aria-expanded={moreOpen}
                aria-controls={moreId}
                aria-label={t('modeHeader.more')}
                title={t('modeHeader.more')}
                onClick={() => setMoreOpen((open) => !open)}
              >
                <MoreHorizontal aria-hidden="true" />
              </button>
              <div id={moreId} className={`mode-entry-more${moreOpen ? ' is-open' : ''}`}>
              <button type="button" className="mode-entry-button" data-tour="language" onClick={() => i18n.changeLanguage(isThai ? 'en' : 'th')} aria-label={t('modeHeader.switchLanguage')} title={t('modeHeader.changeLanguage')}>
                <Globe aria-hidden="true" /><span className="app-language-code">{isThai ? 'TH' : 'EN'}</span><span className="app-menu-label">{t('modeHeader.otherLanguage')}</span>
              </button>
              <Link to="/shop" onClick={(event) => handleLink(event, '/shop')} className="mode-entry-button" data-tour="shop" aria-label={shopLabel} title={shopLabel} aria-current={pathname === '/shop' ? 'page' : undefined}>
                <Store aria-hidden="true" /><span className="app-action-label">{shopLabel}</span>
              </Link>
              <Link to="/leaderboard" onClick={(event) => handleLink(event, '/leaderboard')} className="mode-entry-button" data-tour="leaderboard" aria-label={leaderboardLabel} title={leaderboardLabel} aria-current={pathname === '/leaderboard' ? 'page' : undefined}>
                <Trophy aria-hidden="true" /><span className="app-action-label">{leaderboardLabel}</span>
              </Link>
              <button type="button" className="mode-entry-button" data-tour="tour-help" onClick={() => { setMoreOpen(false); requestTour(); }} aria-label={helpLabel} title={helpLabel}>
                <CircleHelp aria-hidden="true" /><span className="app-menu-label">{helpLabel}</span>
              </button>
              </div>
              </div>
            </div>
          </div>
          <nav className="mode-entry-nav pysim-theme-nav" aria-label={t('modeHeader.modesLabel')}>
            {modes.map((item) => {
              const text = t(`modeHeader.modes.${item.labelKey}`);
              const locked = item.id !== 'learn' && !unlocked;
              return locked ? (
                <button key={item.id} type="button" data-tour={`nav-${item.id}`} className="mode-entry-nav__link mode-entry-nav__link--locked" disabled aria-describedby="mode-unlock-hint" title={lockMessage}>
                  <Lock aria-hidden="true" /><span>{text}</span><span className="mode-entry-lock-level">LV. {GAME_MODE_MIN_LEVEL}</span>
                </button>
              ) : (
                <Link key={item.id} to={item.path} data-tour={`nav-${item.id}`} onClick={(event) => handleLink(event, item.path)} className="mode-entry-nav__link" aria-current={mode === item.id ? 'page' : undefined}>
                  <item.icon aria-hidden="true" /><span>{text}</span>
                  {mode === item.id && <span className="mode-entry-nav__indicator" aria-hidden="true" />}
                </Link>
              );
            })}
          </nav>
          {subnav?.length ? (
            <nav ref={subnavRef} className="mode-entry-subnav" aria-label={t('modeHeader.pagesOf', { mode: label })} data-tour="learning-subnav">
              {subnav.map((item) => (
                <Link key={item.path} to={item.path} onClick={(event) => handleLink(event, item.path)} className="mode-entry-subnav__link" aria-current={item.active ? 'page' : undefined}>
                  {item.icon ? <item.icon aria-hidden="true" /> : null}<span>{item.label}</span>
                </Link>
              ))}
            </nav>
          ) : null}
          {!unlocked && <p id="mode-unlock-hint" className="mode-entry-lock-hint"><Lock aria-hidden="true" />{lockMessage}</p>}
        </div>
      </header>
    </div>
  );
}
