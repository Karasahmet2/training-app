// =========================================================
// The calendar frame every habit shares: the habit switch,
// Day / Week / Month, ‹ period ›, the legend, pinch to zoom,
// and date helpers. Each app lists its habits in habits.js.
// =========================================================
import { esc, icons, dayKey } from './ui.js';
import { HABITS } from './habits.js';

export const VIEWS = ['day', 'week', 'month'];           // zoom order, most detailed first

// ---------- dates ----------
export const keyToDate = (key) => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d); };
export const isKey = (k) => /^\d{4}-\d{2}-\d{2}$/.test(k || '') && !isNaN(keyToDate(k));
export const addDays = (date, n) => { const d = new Date(date); d.setDate(d.getDate() + n); return d; };
export const mondayOf = (date) => addDays(date, -((date.getDay() + 6) % 7));
export const todayKey = () => dayKey(Date.now());
export const isFuture = (key) => key > todayKey();
// #/calendar/<habit>/<view>/<date>; the first habit of the app has no <habit> part
const habitOf = (id) => HABITS.find((h) => h.id === id) || HABITS[0];
export const href = (view, key, habit = HABITS[0].id) =>
  `#/calendar/${habit === HABITS[0].id ? '' : habit + '/'}${habitOf(habit).monthOnly ? 'month' : view}/${key}`;

// One wave strip, reused for every fill
export const WAVE = (fill) =>
  `<svg class="cwave" aria-hidden="true" viewBox="0 0 96 8" preserveAspectRatio="none"><path d="M0 4 Q6 0 12 4 T24 4 T36 4 T48 4 T60 4 T72 4 T84 4 T96 4 V8 H0Z" style="fill:${fill}"/></svg>`;

// =========================================================
// Page shell: title, Day/Week/Month switch, ‹ period ›
// =========================================================
export function shell(view, key, { label, right, prevKey, nextKey, habit = HABITS[0].id, legend }) {
  const me = habitOf(habit);
  const h = (v, k) => href(v, k, habit);
  const tabs = ['day', 'week', 'month'];
  return `
    <header class="head">
      <div><div class="date">${me.name}</div><h1>Calendar</h1></div>
      <a class="icon-btn" href="#/settings" aria-label="Settings">${icons.sliders}</a>
    </header>
    <div class="habit-switch" role="tablist" aria-label="Habit" style="grid-template-columns:repeat(${HABITS.length},minmax(0,1fr))">
      ${HABITS.map((x) => `<a href="${href(view, key, x.id)}" role="tab" aria-selected="${x.id === habit}" class="${x.id === habit ? 'on ' + (x.cls || '') : ''}" data-habit="${x.id}">${x.name}</a>`).join('')}
    </div>
    <div class="zoom ${habit} ${me.monthOnly ? 'hidden' : ''}" role="tablist" aria-label="Zoom">
      ${tabs.map((v) => `<a href="${h(v, key)}" role="tab" aria-selected="${v === view}" class="${v === view ? 'on' : ''}" data-zoom="${v}">${v[0].toUpperCase() + v.slice(1)}</a>`).join('')}
    </div>
    <div class="period">
      <div class="period-nav">
        <a class="icon-btn ghost" href="${h(view, prevKey)}" aria-label="Previous ${view}" data-step="prev">${icons.back}</a>
        <span class="period-label" id="periodLabel">${esc(label)}</span>
        ${nextKey ? `<a class="icon-btn ghost flip" href="${h(view, nextKey)}" aria-label="Next ${view}" data-step="next">${icons.back}</a>`
                  : `<span class="icon-btn ghost flip disabled" aria-hidden="true">${icons.back}</span>`}
      </div>
      <span class="period-right">${esc(right)}</span>
    </div>
    <div class="cal-body" id="calBody"></div>
    <div class="legend">
      ${legend || `<span><i style="background:var(--water)"></i>Up to goal</span>
      <span><i style="background:var(--bonus)"></i>Extra</span>${view === 'month' ? '<span><i class="ring-i water"></i>Week</span>' : ''}`}
      ${me.monthOnly ? '' : '<span class="legend-tip">Pinch to zoom</span>'}
    </div>`;
}

// Two fingers apart = zoom in (month → week → day); together = zoom out.
// On a laptop, a trackpad pinch (ctrl + wheel) does the same.
export function enablePinch(el, kind, key, habit = HABITS[0].id) {
  let startDist = null, done = false;
  const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  const zoom = (dir) => {
    const i = VIEWS.indexOf(kind) + dir;              // -1 = more detail
    if (i < 0 || i >= VIEWS.length || done) return;
    done = true;
    location.hash = href(VIEWS[i], key, habit).slice(1);
  };
  const onStart = (e) => { if (e.touches.length === 2) { startDist = dist(e.touches); done = false; } };
  const onMove = (e) => {
    if (startDist == null || e.touches.length !== 2) return;
    if (e.cancelable) e.preventDefault();
    const r = dist(e.touches) / startDist;
    if (r > 1.25) zoom(-1); else if (r < 0.8) zoom(1);
  };
  const onEnd = () => { startDist = null; };
  let wheelSum = 0, wheelTimer = null;
  const onWheel = (e) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    wheelSum += e.deltaY;
    clearTimeout(wheelTimer);
    wheelTimer = setTimeout(() => { wheelSum = 0; }, 250);
    if (wheelSum < -40) zoom(-1); else if (wheelSum > 40) zoom(1);
  };
  el.style.touchAction = 'pan-x pan-y';            // the page itself doesn't zoom; we do
  el.addEventListener('touchstart', onStart, { passive: true });
  el.addEventListener('touchmove', onMove, { passive: false });
  el.addEventListener('touchend', onEnd);
  el.addEventListener('wheel', onWheel, { passive: false });
  return () => {
    el.style.touchAction = '';
    el.removeEventListener('touchstart', onStart);
    el.removeEventListener('touchmove', onMove);
    el.removeEventListener('touchend', onEnd);
    el.removeEventListener('wheel', onWheel);
    clearTimeout(wheelTimer);
  };
}

