// =========================================================
// Cycling (training-v3): this week's wheel, logging and editing rides.
// Built like Running: the weekly goal is a bike wheel whose tyre fills
// as you ride; past the goal, the inner bonus ring fills.
// Rides are indoor or outdoor.
// The page wears the cycling colour: app.js sets data-sport="ride" on
// <html>, which turns the running colours (--run…) into the bike's.
// =========================================================
import {
  state, addRide, updateRide, deleteRide, restoreItem, rideById,
  rideGoalFor, ridesInWeek, mondayKey, speedKmh
} from './state.js';
import { $, esc, icons, pad, hhmm, dayKey, openSheet, closeSheet, showToast, showBanner } from './ui.js';
import { openSettings } from './settings.js';
import { fmtKm, fmtDur, parseDur } from './running.js';

const WEEKDAY = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const weekLabel = (mon) => {
  const a = new Date(mon), b = new Date(mon); b.setDate(b.getDate() + 6);
  const f = (d) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  return a.getMonth() === b.getMonth() ? `${a.getDate()} – ${f(b)}` : `${f(a)} – ${f(b)}`;
};
const keyDate = (key) => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d); };
export const fmtSpeed = (r) => (r.sec > 0 && r.km > 0 ? `${speedKmh(r).toFixed(1)} km/h` : '–');
export const whereText = (r) => (r.where === 'outdoor' ? 'Outdoor' : 'Indoor');
export const rideLine = (r) => `${whereText(r)} · ${fmtSpeed(r)}`;

// ---------- the wheel ----------
// Rings drawn clockwise from the top, where the valve (start mark) sits.
const C = 100;
const ring = (r) => `M ${C},${C - r} A ${r} ${r} 0 1 1 ${C},${C + r} A ${r} ${r} 0 1 1 ${C},${C - r}`;
const TYRE = ring(86), BONUS = ring(64);
const SPOKES = [...Array(16)].map((_, i) => {
  const a = (i / 16) * Math.PI * 2, r1 = 72, r2 = 78;
  return `<line x1="${(C + Math.sin(a) * r1).toFixed(1)}" y1="${(C - Math.cos(a) * r1).toFixed(1)}" x2="${(C + Math.sin(a) * r2).toFixed(1)}" y2="${(C - Math.cos(a) * r2).toFixed(1)}"/>`;
}).join('');

let shownFrac = null;       // where the wheel was drawn last time (for the animation)

export function mountCycling(view) {
  view.innerHTML = `
    <header class="head">
      <div><div class="date" id="rideWeek"></div><h1>Cycling</h1></div>
      <div class="head-right"><a class="icon-btn" href="#/calendar/ride" id="calBtn" aria-label="Cycling calendar">${icons.cal}</a><button class="icon-btn" id="rideSettings" aria-label="Settings">${icons.sliders}</button></div>
    </header>
    <section class="track-wrap" aria-label="This week's cycling">
      <div class="track wheel" id="track">
        <svg viewBox="0 0 200 200" role="img" id="trackSvg" aria-label="">
          <path d="${TYRE}" class="lane"/>
          <path d="${TYRE}" class="lane-marks"/>
          <path d="${BONUS}" class="lane bonus-lane"/>
          <g class="spokes">${SPOKES}</g>
          <line x1="100" y1="2" x2="100" y2="26" class="start-line"/>
          <path d="${TYRE}" pathLength="100" class="progress" id="trackMain"/>
          <path d="${BONUS}" pathLength="100" class="progress bonus" id="trackBonus"/>
          <g id="notches"></g>
          <circle r="8" class="runner" id="runner"/>
        </svg>
        <div class="track-center">
          <div class="row"><span class="big-num" id="rideTotal">0.0</span><span class="of" id="rideGoalOf"></span></div>
          <span class="sub" id="rideSub"></span>
        </div>
      </div>
      <div class="track-legend">
        <span><i class="sw-main"></i>Weekly goal</span><span><i class="sw-bonus"></i>Bonus ring</span><span><i class="sw-run"></i>Each ride</span>
      </div>
    </section>
    <div class="week-strip" id="weekStrip"></div>
    <section class="run-actions">
      <button class="btn run-primary" id="logRide">${icons.plus} Log a ride</button>
      <button class="custom-btn run-again hidden" id="rideAgain"></button>
    </section>
    <a class="log-link" id="lastRide" href="#/calendar/ride/week"><b>This week's rides</b><span id="rideCount"></span></a>`;

  $('rideSettings').onclick = openSettings;
  $('logRide').onclick = () => openRideSheet();
  $('rideAgain').onclick = () => {
    const last = state.rides[state.rides.length - 1];
    if (last) openRideSheet(null, { km: last.km, sec: last.sec, where: last.where });
  };
  shownFrac = null;
  update();
  return { update, destroy() {} };
}

function update() {
  if (!$('track')) return;
  const week = mondayKey();
  const { goal, bonus } = rideGoalFor(week);
  const rides = ridesInWeek(week);
  const total = rides.reduce((s, r) => s + r.km, 0);
  const extra = Math.max(0, total - goal);
  const mainPct = Math.min(total, goal) / goal * 100;
  const bonusPct = Math.min(extra, bonus) / bonus * 100;
  const n = rides.length, rs = `${n} ride${n === 1 ? '' : 's'}`;

  $('rideWeek').textContent = 'This week · ' + weekLabel(keyDate(week));
  $('rideTotal').textContent = fmtKm(total);
  $('rideGoalOf').textContent = `/ ${+goal.toFixed(1)} km`;
  $('rideSub').innerHTML = total >= goal ? `<span class="x-run">+${fmtKm(extra)} km bonus</span> · ${rs}`
    : n ? `${fmtKm(goal - total)} km to go · ${rs}` : 'No rides yet this week';
  $('trackSvg').setAttribute('aria-label', `This week: ${fmtKm(total)} of ${goal} kilometres`);
  $('track').classList.toggle('reached', total >= goal);

  const main = $('trackMain'), bon = $('trackBonus');
  const from = shownFrac || { main: 0, bonus: 0 };
  animateDash(main, from.main, mainPct, 0);
  animateDash(bon, from.bonus, bonusPct, from.main < 100 && mainPct >= 100 ? 1100 : 0);
  shownFrac = { main: mainPct, bonus: bonusPct };
  // an empty ring shows nothing (a round line end would leave a dot)
  main.style.opacity = mainPct > 0 ? '' : '0';
  bon.style.opacity = bonusPct > 0 ? '' : '0';

  // a small marker where each ride ended (on the tyre)
  let sum = 0;
  const marks = [];
  if (main.getTotalLength) rides.slice(0, -1).forEach((r) => {
    sum += r.km;
    if (sum < goal) {
      const p = main.getPointAtLength(main.getTotalLength() * sum / goal);
      marks.push(`<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4" class="notch"/>`);
    }
  });
  $('notches').innerHTML = marks.join('');
  moveDot(from, { main: mainPct, bonus: bonusPct }, from.main < 100 && mainPct >= 100);

  // week strip: one small pill per day; indoor days get a small house mark
  const mon = keyDate(week);
  const today = dayKey(Date.now());
  const fullDay = goal / 2.5;
  $('weekStrip').innerHTML = WEEKDAY.map((wd, i) => {
    const d = new Date(mon); d.setDate(d.getDate() + i);
    const k = dayKey(d.getTime());
    const day = rides.filter((r) => dayKey(r.ts) === k);
    const km = day.reduce((s, r) => s + r.km, 0);
    const indoor = day.some((r) => r.where === 'indoor');
    const future = k > today;
    const inner = `<div class="pill ${k === today ? 'today' : ''}">${km ? `<div class="pill-fill" style="height:${Math.min(100, km / fullDay * 100).toFixed(0)}%;animation-delay:${200 + i * 80}ms"></div>` : ''}${indoor ? `<span class="pill-slope">${icons.indoor}</span>` : ''}</div>
      <span class="wd ${k === today ? 'today' : ''}">${wd}</span><span class="km">${km ? fmtKm(km) : '–'}</span>`;
    const name = d.toLocaleDateString('en-GB', { weekday: 'long' });
    return future ? `<div class="day future" aria-label="${name}, not yet">${inner}</div>`
      : `<a class="day" href="#/calendar/ride/day/${k}" aria-label="${name}, ${km ? fmtKm(km) + ' km' : 'no ride'}">${inner}</a>`;
  }).join('');

  const last = state.rides[state.rides.length - 1];
  const again = $('rideAgain');
  again.classList.toggle('hidden', !last);
  if (last) again.textContent = `Same as last: ${fmtKm(last.km)} km · ${whereText(last).toLowerCase()}`;
  $('rideCount').textContent = n ? `${rs} · ${fmtDur(rides.reduce((s, r) => s + r.sec, 0))} ›` : 'None yet ›';
}

function animateDash(path, from, to, delay) {
  path.style.strokeDasharray = `${to.toFixed(2)} 100`;
  if (Math.abs(from - to) < 0.01 || !path.animate) return;
  path.animate([{ strokeDasharray: `${from.toFixed(2)} 100` }, { strokeDasharray: `${to.toFixed(2)} 100` }],
    { duration: 1100, delay, easing: 'cubic-bezier(.3,.7,.3,1)', fill: 'backwards' });
}

// The white dot rolls round the tyre to the new total
function moveDot(from, to, crossed) {
  const dot = $('runner');
  const main = $('trackMain'), bon = $('trackBonus');
  if (!dot || !main.getTotalLength) return;
  const place = (lane, pct) => {
    const p = lane.getPointAtLength(lane.getTotalLength() * Math.min(pct, 99.9) / 100);
    dot.setAttribute('cx', p.x.toFixed(1)); dot.setAttribute('cy', p.y.toFixed(1));
  };
  const onBonus = to.bonus > 0;
  dot.classList.toggle('hidden', to.main === 0);
  if (to.main === 0) return;
  const t0 = performance.now();
  const step = (now) => {
    const k = Math.min(1, (now - t0) / 1100);
    const e = 1 - Math.pow(1 - k, 3);
    if (crossed && onBonus) {
      if (k < 0.5) place(main, from.main + (100 - from.main) * (e / 0.875));
      else place(bon, to.bonus * Math.min(1, (e - 0.5) / 0.5));
    } else if (onBonus) place(bon, from.bonus + (to.bonus - from.bonus) * e);
    else place(main, from.main + (to.main - from.main) * e);
    if (k < 1 && document.body.contains(dot)) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// =========================================================
// Log a ride / change a ride
// =========================================================
export function openRideSheet(ride = null, preset = null) {
  const now = new Date();
  const lastWhere = state.rides.length ? state.rides[state.rides.length - 1].where : 'indoor';
  const base = ride || { km: 20, sec: 0, where: lastWhere, ...(preset || {}) };
  const date = ride ? new Date(ride.ts) : (preset && preset.ts ? new Date(preset.ts) : now);
  const dateVal = dayKey(date.getTime());
  const timeVal = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  const kmChips = [10, 15, 20, 30, 50];
  let where = base.where;

  openSheet(`
    <div class="sheet-head"><h2>${ride ? 'Change ride' : 'Log a ride'}</h2><button class="icon-btn" data-close aria-label="Close">${icons.close}</button></div>
    <div class="seg" role="tablist" aria-label="Where">
      <button role="tab" data-where="indoor">${icons.spin}Indoor</button>
      <button role="tab" data-where="outdoor">${icons.bike}Outdoor</button>
    </div>
    <div class="run-fields">
      <div class="run-field"><label for="kmIn">Distance</label><div><input id="kmIn" inputmode="decimal" value="${fmtKm(base.km)}" autocomplete="off"><span>km</span></div></div>
      <div class="run-field"><label for="durIn">Time</label><div><input id="durIn" inputmode="numeric" placeholder="45:00" value="${base.sec ? fmtDur(base.sec) : ''}" autocomplete="off"><span>min</span></div></div>
    </div>
    <div class="pills" id="kmChips">${kmChips.map((k) => `<button class="pill-btn" data-km="${k}">${k} km</button>`).join('')}</div>
    <div class="run-stats two">
      <div><span>Average speed</span><b id="speedOut">–</b></div>
      <div><span>Per 10 km</span><b id="per10Out">–</b></div>
    </div>
    <label class="fl run-note">Note (optional)<textarea id="rideNote" class="text-in grow" rows="2" maxlength="2000" placeholder="How did it feel? Route, programme, weather…">${esc(base.note || '')}</textarea></label>
    <div class="when-row">
      <label for="rideDate">When</label>
      <input id="rideDate" type="date" value="${dateVal}" max="${dayKey(Date.now())}">
      <input id="rideTime" type="time" value="${timeVal}" aria-label="Start time">
    </div>
    <button class="btn run-primary" id="saveRide">${ride ? 'Save' : 'Save ride'}</button>
    ${ride ? '<button class="btn danger" id="delRide">Delete this ride</button>' : ''}`, {
    label: ride ? 'Change ride' : 'Log a ride',
    onMount: (sheet) => {
      const kmIn = $('kmIn'), durIn = $('durIn');
      const readKm = () => Number(String(kmIn.value).replace(',', '.'));
      const sync = () => {
        sheet.querySelectorAll('[data-where]').forEach((b) => {
          const on = b.dataset.where === where; b.classList.toggle('on', on); b.setAttribute('aria-selected', on);
        });
        sheet.querySelectorAll('[data-km]').forEach((b) => b.classList.toggle('on', Number(b.dataset.km) === readKm()));
        const r = { km: readKm(), sec: parseDur(durIn.value) };
        const ok = r.km > 0 && r.sec > 0;
        $('speedOut').textContent = ok ? fmtSpeed(r) : '–';
        $('per10Out').textContent = ok ? fmtDur(r.sec / r.km * 10) : '–';
      };
      sheet.querySelectorAll('[data-where]').forEach((b) => { b.onclick = () => { where = b.dataset.where; sync(); }; });
      sheet.querySelectorAll('[data-km]').forEach((b) => { b.onclick = () => { kmIn.value = b.dataset.km; sync(); }; });
      [kmIn, durIn].forEach((el) => { el.oninput = sync; });
      const note = $('rideNote');
      const grow = () => { note.style.height = 'auto'; note.style.height = note.scrollHeight + 2 + 'px'; };
      note.oninput = grow; grow();
      sync();
      if (!ride) (base.sec ? $('saveRide') : durIn).focus();

      $('saveRide').onclick = async () => {
        const km = readKm(), sec = parseDur(durIn.value);
        if (!(km > 0 && km <= 500)) { showToast('Enter the distance in km'); kmIn.focus(); return; }
        if (!(sec > 0 && sec < 48 * 3600)) { showToast('Enter the time, like 45:00'); durIn.focus(); return; }
        const [y, m, d] = $('rideDate').value.split('-').map(Number);
        const [hh, mm] = ($('rideTime').value || timeVal).split(':').map(Number);
        const ts = new Date(y, m - 1, d, hh, mm).getTime();
        if (!(ts > 0)) { showToast('Pick a date'); return; }
        if (ts > Date.now()) { showToast("That time hasn't happened yet"); return; }
        const data = { km, sec, where, ts, note: $('rideNote').value };
        closeSheet();
        if (ride) {
          const before = await updateRide(ride.id, data);
          showToast(`Saved ${fmtKm(km)} km`, { undo: () => updateRide(ride.id, before) });
        } else {
          const week = mondayKey(ts);
          const { goal } = rideGoalFor(week);
          const beforeTotal = ridesInWeek(week).reduce((s, r) => s + r.km, 0);
          const saved = await addRide(data);
          location.hash = '#/cycling/ride/' + saved.id;
          if (week === mondayKey() && beforeTotal < goal && beforeTotal + km >= goal) {
            setTimeout(() => showBanner('Weekly goal reached!', 'The bonus ring is open.'), 900);
          }
        }
      };
      if (ride) $('delRide').onclick = async () => {
        closeSheet();
        const r = await deleteRide(ride.id);
        if (r) showToast(`Deleted the ${fmtKm(r.km)} km ride`, { undo: () => restoreItem(r.id) });
      };
    }
  });
}

// =========================================================
// A ride's own page: right after saving it, or later from the calendar.
// Address: #/cycling/ride/ID
// =========================================================
export function mountRidePage(view, params = []) {
  const id = params[1];
  const draw = () => {
    const r = rideById(id);
    if (!r) {
      view.innerHTML = `<header class="subhead"><button class="icon-btn ghost" id="backBtn" aria-label="Back">${icons.back}</button><div class="sh-title"><h1>Ride</h1></div></header><p class="empty">This ride isn't here any more.</p>`;
      $('backBtn').onclick = () => { location.hash = '#/cycling'; };
      return;
    }
    const week = mondayKey(r.ts);
    const { goal } = rideGoalFor(week);
    const total = ridesInWeek(week).reduce((s, x) => s + x.km, 0);
    const day = new Date(r.ts).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
    view.innerHTML = `
      <header class="subhead">
        <button class="icon-btn ghost" id="backBtn" aria-label="Back">${icons.back}</button>
        <div class="sh-title"><h1>${fmtKm(r.km)} km ride</h1><span>${day} · ${hhmm(r.ts)}</span></div>
      </header>
      <div class="done-hero"><span class="done-check run">✓</span><b>Ride done</b>
        <span class="dh-btns"><button class="pill small" id="editRide">✎ Edit</button><button class="pill small danger" id="delRidePage">Delete</button></span></div>
      <div class="wbrief big run">
        <span><b>${fmtKm(r.km)}</b>km</span><span><b>${fmtDur(r.sec)}</b>time</span><span><b>${speedKmh(r).toFixed(1)}</b>km/h</span>
      </div>
      <ul class="done-rows">
        <li><span class="dr-name">Where</span><span class="dr-vals">${whereText(r)}</span></li>
        <li><span class="dr-name">Per 10 km</span><span class="dr-vals">${fmtDur(r.sec / r.km * 10)}</span></li>
        <li><span class="dr-name">That week</span><span class="dr-vals">${fmtKm(total)} / ${+goal.toFixed(1)} km${total >= goal ? ' <i class="ok">✓</i>' : ''}</span></li>
      </ul>
      <label class="fl note-fl">Note<textarea id="ridePageNote" class="text-in grow" rows="3" maxlength="2000" placeholder="How did it feel? Route, programme, weather…">${esc(r.note || '')}</textarea></label>
      <div class="page-end"></div>`;
    $('backBtn').onclick = () => { if (history.state && history.state.depth > 0) history.back(); else location.hash = '#/cycling'; };
    const note = $('ridePageNote');
    const grow = () => { note.style.height = 'auto'; note.style.height = note.scrollHeight + 2 + 'px'; };
    grow();
    note.oninput = grow;
    note.onchange = async () => { await updateRide(r.id, { note: note.value }); };
    $('editRide').onclick = () => openRideSheet(r);
    $('delRidePage').onclick = () => {
      openSheet(`
        <div class="sheet-head"><h2>Delete this ride?</h2><button class="icon-btn" data-close aria-label="Close">${icons.close}</button></div>
        <p class="hint">${fmtKm(r.km)} km · ${day}. It goes to the Trash for 30 days, so you can still bring it back.</p>
        <div class="btn-row"><button class="btn" data-close>Keep it</button><button class="btn danger-fill" id="confirmDelRide">Delete ride</button></div>`, {
        label: 'Delete this ride?',
        onMount: () => {
          $('confirmDelRide').onclick = async () => {
            closeSheet();
            const x = await deleteRide(r.id);
            location.replace('#/cycling');
            if (x) showToast(`Deleted the ${fmtKm(x.km)} km ride`, { undo: () => restoreItem(x.id) });
          };
        }
      });
    };
  };
  draw();
  return { update: () => { if (document.activeElement?.id !== 'ridePageNote') draw(); }, destroy() {} };
}
