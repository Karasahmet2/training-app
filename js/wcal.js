// =========================================================
// Workout calendar (Update 10): month only. Each day shows a dot per
// workout in its type's colour; the WEEK column counts workouts.
// Tap a day to see its workouts under the month.
// Address: #/calendar/month/2026-12-04 (that day is selected)
// =========================================================
import { WTYPES, WTYPE_IDS, sessionsOn, sessionStats } from './state.js';
import { $, esc, dayKey } from './ui.js';
import { shell, href, keyToDate, isKey, addDays, mondayOf, todayKey, isFuture } from './calshell.js';
import { tdot } from './workout.js';

const WEEKDAYS = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];
let filter = 'all';

export function mountWorkoutCalendar(view, params = []) {
  let key = params[1];
  if (!isKey(key) || isFuture(key)) key = todayKey();
  const draw = () => {
    const focus = keyToDate(key);
    const first = new Date(focus.getFullYear(), focus.getMonth(), 1);
    const days = new Date(focus.getFullYear(), focus.getMonth() + 1, 0).getDate();
    const today = todayKey();
    const on = (k) => sessionsOn(k).filter((x) => filter === 'all' || x.type === filter);
    let monthCount = 0;
    for (let d = 1; d <= days; d++) monthCount += on(dayKey(new Date(first.getFullYear(), first.getMonth(), d))).length;
    const prev = dayKey(new Date(first.getFullYear(), first.getMonth() - 1, 1));
    const nf = new Date(first.getFullYear(), first.getMonth() + 1, 1);
    view.innerHTML = shell('month', key, {
      habit: 'workout',
      legend: WTYPE_IDS.map((t) => `<span><i style="background:${WTYPES[t].color};border-radius:50%"></i>${WTYPES[t].name}</span>`).join(''),
      label: first.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }),
      right: `${monthCount} workout${monthCount === 1 ? '' : 's'}`,
      prevKey: prev, nextKey: dayKey(nf) <= today ? dayKey(nf) : null
    });
    const start = mondayOf(first);
    const rows = Math.ceil(((first.getDay() + 6) % 7 + days) / 7);
    let cells = '';
    for (let r = 0; r < rows; r++) {
      let n = 0;
      for (let c = 0; c < 7; c++) {
        const date = addDays(start, r * 7 + c), k = dayKey(date);
        const list = on(k);
        n += list.length;
        const other = date.getMonth() !== first.getMonth(), future = isFuture(k);
        const cls = ['mcell', 'wcell', other && 'other', future && 'future', k === today && 'today', k === key && 'selected'].filter(Boolean).join(' ');
        const inner = `<span class="mnum">${date.getDate()}</span><span class="dots">${list.map((x) => tdot(x.type)).join('')}</span>`;
        const aria = `${date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}, ${list.length} workout${list.length === 1 ? '' : 's'}`;
        cells += future ? `<span class="${cls}" aria-label="${aria}" data-day="${k}">${inner}</span>`
          : `<a class="${cls}" href="${href('month', k, 'workout')}" aria-label="${aria}" aria-current="${k === key ? 'date' : 'false'}" data-day="${k}">${inner}</a>`;
      }
      cells += `<span class="wk-col" data-week="${r}"><b>${n}</b><small>workout${n === 1 ? '' : 's'}</small></span>`;
    }
    const sel = on(key);
    const selDate = keyToDate(key).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
    $('calBody').innerHTML = `
      <div class="wchips cal" id="calTypes" role="group" aria-label="Type">${[['all', 'All', null], ...WTYPE_IDS.map((t) => [t, WTYPES[t].name, WTYPES[t].color])].map(([v, nm, c]) =>
        `<button class="wchip${filter === v ? ' on' : ''}" data-v="${v}" aria-pressed="${filter === v}" ${c ? `style="--c:${c}"` : ''}>${c ? `<i style="background:${c}"></i>` : ''}${nm}</button>`).join('')}</div>
      <div class="mgrid8 weekdays">${WEEKDAYS.map((w) => `<span>${w}</span>`).join('')}<span>WEEK</span></div>
      <div class="mgrid8" id="monthGrid">${cells}</div>
      <div class="day-notes-head"><h2 id="selDay">${selDate}</h2></div>
      <ul class="wcal-day" id="dayWorkouts">${sel.length ? sel.map((x) => { const st = sessionStats(x); return `<li><a href="#/workout/session/${x.id}">${tdot(x.type)}<b>${esc(x.name)}</b><span>${st.moves} moves · ${st.sets} sets · ${st.min} min ›</span></a></li>`; }).join('') : '<li class="empty">No workout on this day.</li>'}</ul>`;
    $('calTypes').onclick = (ev) => { const b = ev.target.closest('[data-v]'); if (b) { filter = b.dataset.v; draw(); } };
  };
  draw();
  return { update: draw, destroy() {} };
}
