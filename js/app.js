// =========================================================
// Training: start-up and pages. Each page has an address:
//   #/workout                      Workout: last 14 days, current workouts
//   #/workout/list, /edit/ID|new   Workouts, and the workout editor
//   #/workout/moves                Moves
//   #/workout/do/ID, /session/ID   Logging a workout, and a finished one
//   #/running                      Running: this week's track
//   #/running/run/ID               One run, with its note (Update 11)
//   #/cycling, #/cycling/ride/ID   Cycling: this week's wheel, one ride (v3)
//   #/calendar/month/YYYY-MM-DD    Workout calendar
//   #/calendar/run/month|week|day/YYYY-MM-DD   Running calendar
//   #/calendar/ride/month|week|day/YYYY-MM-DD  Cycling calendar
//   #/settings                     Settings
// Calendars open from the calendar button at the top of each page.
// Split from the Tracker app in Update 11.
// =========================================================
import { load, onChange, state, setSetting, reloadAll } from './state.js';
import { fromTracker } from './db.js';
import { $, dayKey, handleBack, isSheetOpen, showToast } from './ui.js';
import { mountRunning, mountRunPage } from './running.js';
import { mountRunCalendar } from './runcal.js';
import { mountCycling, mountRidePage } from './cycling.js';
import { mountRideCalendar } from './ridecal.js';
import { applyTheme } from './themes.js';
import { askPersist, checkPersisted, backupDue, hasAnyData } from './safety.js';
import { openBackup, mountSettings } from './settings.js';
import { mountWorkout, mountWorkoutList, mountWorkoutEdit, mountMoves } from './workout.js';
import { mountSessionLog, mountSessionDone } from './wlog.js';
import { mountWorkoutCalendar } from './wcal.js';

const routes = {
  '/running': { tab: 'running', mount: mountRunning },
  '/running/run': { tab: 'running', mount: (view, p) => mountRunPage(view, ['run', ...p]) },
  '/calendar': { tab: 'workout', mount: mountWorkoutCalendar },   // takes /month/date after it
  '/calendar/run': { tab: 'running', mount: mountRunCalendar },
  '/cycling': { tab: 'cycling', mount: mountCycling },
  '/cycling/ride': { tab: 'cycling', mount: (view, p) => mountRidePage(view, ['ride', ...p]) },
  '/calendar/ride': { tab: 'cycling', mount: mountRideCalendar },
  '/workout': { tab: 'workout', mount: mountWorkout },
  '/workout/list': { tab: 'workout', mount: mountWorkoutList },
  '/workout/edit': { tab: 'workout', mount: mountWorkoutEdit },
  '/workout/moves': { tab: 'workout', mount: mountMoves },
  '/workout/do': { tab: 'workout', mount: mountSessionLog },
  '/workout/session': { tab: 'workout', mount: mountSessionDone },
  '/settings': { tab: null, mount: mountSettings }
};

let page = null;                  // { update, destroy } of the page on screen
let lastDay = dayKey(Date.now());

// Finds the page for the address. Anything after a known page is passed on,
// e.g. #/calendar/day/2026-11-17 → calendar page with ['day', '2026-11-17'].
function resolve() {
  const parts = (location.hash.replace(/^#/, '') || '/workout').split('/').filter(Boolean);
  for (let n = parts.length; n > 0; n--) {
    const path = '/' + parts.slice(0, n).join('/');
    if (routes[path]) return { route: routes[path], params: parts.slice(n) };
  }
  return { route: routes['/workout'], params: [] };
}

function show() {
  const { route, params } = resolve();
  if (page) page.destroy();
  // v3: the Cycling pages wear the bike's colour (see data-sport in style.css)
  if (route.tab === 'cycling') document.documentElement.dataset.sport = 'ride';
  else delete document.documentElement.dataset.sport;
  page = route.mount($('view'), params);
  document.querySelectorAll('#nav [data-tab]').forEach((a) => {
    const on = a.dataset.tab === route.tab;
    a.classList.toggle('active', on);
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  window.scrollTo(0, 0);
}

// Stamp every page's history entry with how deep we are, so back arrows know
// whether an app page is behind them.
function stampDepth() {
  const st = history.state;
  if (!st || st.depth == null) {
    const prev = Number(sessionStorage.getItem('depth') || 0);
    history.replaceState({ depth: location.hash ? prev + 1 : 0 }, '');
  }
  sessionStorage.setItem('depth', String(history.state.depth));
}

async function start() {
  // a copy of the app from before Update 7 is still open and holding the data
  window.addEventListener('app:blocked', () => {
    $('view').innerHTML = `<div class="soon"><h1>Close the other copy</h1><p>Another copy of this app is still open (in Chrome or as the installed app). Close it from your recent apps, and this one will open. Your data is safe.</p></div>`;
  });
  try {
    await load();
  } catch (e) {
    $('view').innerHTML = `<div class="soon"><h1>Can't open saved data</h1><p>Your browser blocked storage. Try a normal (not private) window.</p></div>`;
    return;
  }
  // Update 11: the first time, bring runs and workouts over from the Tracker
  if (!state.settings.movedFromTracker) {
    const n = await fromTracker().catch(() => null);
    if (n !== null) {
      await setSetting('movedFromTracker', true);
      if (n) { await reloadAll(); sessionStorage.setItem('movedCount', String(n)); }
    }
  }
  applyTheme(state.settings.theme);
  onChange(() => { if ((document.documentElement.dataset.theme || 'midnight') !== state.settings.theme) applyTheme(state.settings.theme); });
  // Update 8: open on the start page chosen in Settings
  const START = { workout: '#/workout', running: '#/running', cycling: '#/cycling' };
  if (!location.hash) history.replaceState({ depth: 0 }, '', START[state.settings.startPage] || '#/workout');
  else if (!history.state) history.replaceState({ depth: 0 }, '');
  sessionStorage.setItem('depth', String(history.state.depth));

  window.addEventListener('hashchange', () => { stampDepth(); show(); });
  // The phone's back gesture closes an open sheet first.
  window.addEventListener('popstate', () => { if (isSheetOpen()) handleBack(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && isSheetOpen()) history.back(); });

  onChange(() => page && page.update());

  // New day at midnight, or when the app comes back to the front
  const checkDay = () => {
    const k = dayKey(Date.now());
    if (k !== lastDay) { lastDay = k; page && page.update(); }
  };
  setInterval(checkDay, 30000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { checkDay(); page && page.update(); } });

  show();
  registerServiceWorker();

  // Update 7: protect the data from automatic clean-up, and nudge about backups
  if (!(await checkPersisted())) askPersist();
  if (sessionStorage.getItem('movedCount')) {
    showToast(`Brought over ${sessionStorage.getItem('movedCount')} runs, moves and workouts from the Tracker`, { ms: 6000 });
    sessionStorage.removeItem('movedCount');
  }
  setTimeout(() => {
    // never cover another message (like "Added 330 ml · Undo"); tests switch these off
    if ($('toastSlot').innerHTML || sessionStorage.getItem('quiet') === '1') return;
    if (!hasAnyData() && !state.settings.welcomeSeen) {
      showToast('Starting fresh? If you had data before, restore a backup.', { action: { label: 'Restore', fn: openBackup }, ms: 9000 });
      setSetting('welcomeSeen', true);
    } else if (backupDue() && sessionStorage.getItem('backupNag') !== '1') {
      sessionStorage.setItem('backupNag', '1');
      showToast('Time for a backup — it keeps your data safe outside Chrome.', { action: { label: 'Back up', fn: openBackup }, ms: 8000 });
    }
  }, 1200);
}

// Offline + updates: when a new version is installed the app refreshes itself once.
function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
  const hadController = !!navigator.serviceWorker.controller;
  let refreshed = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || refreshed) return;
    refreshed = true;
    sessionStorage.setItem('justUpdated', '1');
    location.reload();
  });
  navigator.serviceWorker.register('sw.js').catch(() => {});
  if (sessionStorage.getItem('justUpdated')) {
    sessionStorage.removeItem('justUpdated');
    import('./config.js').then(({ APP_VERSION }) => showToast(`Updated to ${APP_VERSION}`));
  }
}

start();
