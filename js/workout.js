// =========================================================
// Workout (Update 10): the main page, your workouts, the workout
// editor and your moves.
//   #/workout              last 14 days, the day you tap, current workouts
//   #/workout/list         every workout, by type and Current / Previous
//   #/workout/edit/ID      edit a workout (ID 'new' makes one)
//   #/workout/moves        your moves (archived ones too)
// Logging a workout lives in wlog.js.
// =========================================================
import {
  state, WTYPES, WTYPE_IDS, moveById, workoutById, saveMove, deleteMove, moveUses, saveWorkout,
  deleteWorkout, duplicateWorkout, newBlock, itemFor, brief, startSession, activeSession,
  sessionStats, sessionsOn, lastDone, restoreItem, restNow, mmss
} from './state.js';
import { $, esc, icons, dayKey, hhmm, longDate, openSheet, closeSheet, isSheetOpen, showToast, goBack, uid } from './ui.js';
import { addDays, mondayOf, keyToDate } from './calshell.js';
import { openSettings } from './settings.js';

// ---------- small shared pieces ----------
export const typeColor = (t) => (WTYPES[t] ? WTYPES[t].color : '#8B9BB8');
export const tdot = (t) => `<i class="tdot" style="background:${typeColor(t)}"></i>`;
const shortDate = (ts) => new Date(ts).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
export const briefText = (b) => `${b.moves} move${b.moves === 1 ? '' : 's'} · ${b.sets} set${b.sets === 1 ? '' : 's'} · ~${b.min} min`;
const kgText = (kg) => (kg ? `+${kg} kg` : '');
export const targetText = (it, move) => {
  const m = move || moveById(it.moveId) || it;
  const each = m.side ? ' each side' : '';
  return (m.mode === 'time' ? `${it.secs} s` : `${it.reps} reps`) + each;
};

// Close the open sheet, then do something (like going to another page) once it's gone
export function closeThen(fn) {
  if (!isSheetOpen()) { fn(); return; }
  if (history.state && history.state.sheet) {
    window.addEventListener('popstate', () => setTimeout(fn, 0), { once: true });
    closeSheet();
  } else { closeSheet(); setTimeout(fn, 0); }
}

function chipRow(id, sel, { all = true, label = 'Type' } = {}) {
  const items = (all ? [['all', 'All', null]] : []).concat(WTYPE_IDS.map((t) => [t, WTYPES[t].name, WTYPES[t].color]));
  return `<div class="wchips" id="${id}" role="group" aria-label="${label}">${items.map(([v, n, c]) =>
    `<button class="wchip${sel === v ? ' on' : ''}" data-v="${v}" aria-pressed="${sel === v}" ${c ? `style="--c:${c}"` : ''}>${c ? `<i style="background:${c}"></i>` : ''}${n}</button>`).join('')}</div>`;
}

export async function startWorkout(id) {
  const act = activeSession();
  if (act) {
    showToast(`Finish ${act.name} first`, { action: { label: 'Continue', fn: () => { location.hash = '#/workout/do/' + act.id; } } });
    return;
  }
  const x = await startSession(id);
  if (x) location.hash = '#/workout/do/' + x.id;
}

export function workoutCard(w, { start = true, menu = true } = {}) {
  const last = lastDone(w.id);
  const tags = `${w.current ? '<span class="wtag cur">● Current</span>' : ''}${w.previous ? '<span class="wtag prev">◷ Previous</span>' : ''}`;
  return `
    <li class="wocard" data-wid="${w.id}" style="--c:${typeColor(w.type)}">
      <button class="wc-main" data-open="${w.id}" aria-label="Edit ${esc(w.name)}">
        <span class="wc-name"><b>${esc(w.name)}</b>${tags}</span>
        <span class="wc-brief">${briefText(brief(w.blocks))}</span>
        <span class="wc-last">${last ? 'Last done ' + shortDate(last.ts) : 'Not done yet'}</span>
      </button>
      ${menu ? `<button class="wc-more" data-menu="${w.id}" aria-label="More for ${esc(w.name)}">${icons.more}</button>` : ''}
      ${start ? `<button class="wc-start" data-start="${w.id}" aria-label="Start ${esc(w.name)}">${icons.play}</button>` : ''}
    </li>`;
}

// clicks on workout cards: start, ⋯ menu, open (edit)
function wireCards(list) {
  list.onclick = (ev) => {
    const s = ev.target.closest('[data-start]');
    if (s) { startWorkout(s.dataset.start); return; }
    const m = ev.target.closest('[data-menu]');
    if (m) { openWorkoutMenu(workoutById(m.dataset.menu)); return; }
    const o = ev.target.closest('[data-open]');
    if (o) location.hash = '#/workout/edit/' + o.dataset.open;
  };
}

function openWorkoutMenu(w) {
  if (!w) return;
  openSheet(`
    <div class="sheet-head"><h2>${esc(w.name)}</h2><button class="icon-btn" data-close aria-label="Close">${icons.close}</button></div>
    <div class="menu-list">
      <button id="mCur" class="mi cur">${w.current ? '● Remove from Current' : '● Mark as Current'}</button>
      <button id="mPrev" class="mi prev">${w.previous ? '◷ Remove from Previous' : '◷ Move to Previous'}</button>
      <button id="mEdit" class="mi">Edit</button>
      <button id="mDup" class="mi">Duplicate</button>
      <button id="mDel" class="mi danger">Delete</button>
    </div>`, {
    label: w.name + ' actions',
    onMount: () => {
      $('mCur').onclick = async () => { closeSheet(); await saveWorkout({ ...w, current: !w.current }); };
      $('mPrev').onclick = async () => { closeSheet(); await saveWorkout({ ...w, previous: !w.previous }); };
      $('mEdit').onclick = () => closeThen(() => { location.hash = '#/workout/edit/' + w.id; });
      $('mDup').onclick = async () => {
        const copy = await duplicateWorkout(w.id);
        closeThen(() => { location.hash = '#/workout/edit/' + copy.id; });
      };
      $('mDel').onclick = async () => {
        closeSheet();
        await deleteWorkout(w.id);
        showToast(`Deleted ${w.name}`, { undo: () => restoreItem(w.id) });
      };
    }
  });
}

const subhead = (title, sub, right = '', back = '/workout') => `
  <header class="subhead">
    <button class="icon-btn ghost" id="backBtn" aria-label="Back" data-back="${back}">${icons.back}</button>
    <div class="sh-title"><h1>${esc(title)}</h1>${sub ? `<span id="subLine">${sub}</span>` : ''}</div>${right}
  </header>`;
const wireBack = () => { $('backBtn').onclick = () => goBack($('backBtn').dataset.back); };

// =========================================================
// Main page
// =========================================================
let selDay = null;
// Update 12: the in-progress banner shows the rest time while resting
const actLine = (act) => { const r = restNow(act); return r ? `resting <b class="${r.over ? 'rest-over' : 'rest-on'}">${mmss(r.secs)}</b>` : `started ${hhmm(act.ts)}`; };

export function mountWorkout(view) {
  const restTick = setInterval(() => { const el = $('actRest'), act = activeSession(); if (el && act) el.innerHTML = actLine(act); }, 1000);
  const draw = () => {
    const today = dayKey(Date.now());
    const start = addDays(mondayOf(new Date()), -7);
    const days = [...Array(14)].map((_, i) => dayKey(addDays(start, i)));
    if (!selDay || !days.includes(selDay)) {
      const withLog = days.filter((k) => k <= today && sessionsOn(k).length);
      selDay = withLog.length ? withLog[withLog.length - 1] : today;
    }
    const act = activeSession();
    const week = (from) => {
      const ks = days.slice(from, from + 7);
      const n = ks.reduce((s, k) => s + sessionsOn(k).length, 0);
      const a = keyToDate(ks[0]), b = keyToDate(ks[6]);
      const lab = `${a.getDate()}${a.getMonth() !== b.getMonth() ? ' ' + a.toLocaleDateString('en-GB', { month: 'short' }) : ''} – ${b.getDate()} ${b.toLocaleDateString('en-GB', { month: 'short' })}`;
      const cells = ks.map((k) => {
        const d = keyToDate(k), ss = sessionsOn(k), fut = k > today;
        const cls = ['dcell', k === selDay && 'sel', k === today && 'today', fut && 'future', !ss.length && 'none'].filter(Boolean).join(' ');
        return `<button class="${cls}" data-day="${k}" aria-pressed="${k === selDay}" ${fut ? 'disabled' : ''} aria-label="${d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}, ${ss.length} workout${ss.length === 1 ? '' : 's'}">
          <span>${'MTWTFSS'[(d.getDay() + 6) % 7]}</span><b>${d.getDate()}</b><span class="dots">${ss.map((x) => tdot(x.type)).join('')}</span></button>`;
      }).join('');
      return `<div class="wk-row-head"><span>${lab}</span><span>${n} workout${n === 1 ? '' : 's'}</span></div><div class="dgrid">${cells}</div>`;
    };
    const total = days.reduce((s, k) => s + sessionsOn(k).length, 0);
    const ss = sessionsOn(selDay);
    const selName = keyToDate(selDay).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
    const daySum = ss.length ? ss.map((x) => {
      const st = sessionStats(x);
      return `<a class="day-sum" href="#/workout/session/${x.id}" data-session="${x.id}">
        <span class="ds-name">${tdot(x.type)}<b>${esc(x.name)}</b><span class="open">open ›</span></span>
        <span class="ds-stats"><span><b>${st.moves}</b>moves</span><span><b>${st.sets}</b>sets</span><span><b>${st.min}</b>min</span></span></a>`;
    }).join('') : `<p class="ds-none">${selDay === today ? 'No workout yet today.' : 'No workout on this day.'}</p>`;
    const current = state.workouts.filter((w) => w.current);

    view.innerHTML = `
      <header class="head">
        <div><div class="date">${esc(longDate())}</div><h1>Workout</h1></div>
        <div class="head-right"><a class="icon-btn" href="#/calendar" id="calBtn" aria-label="Workout calendar">${icons.cal}</a><button class="icon-btn" id="wkSettings" aria-label="Settings">${icons.sliders}</button></div>
      </header>
      ${act ? `<a class="wk-active" href="#/workout/do/${act.id}" id="continueBtn">${tdot(act.type)}<span><b>${esc(act.name)}</b> in progress · <i id="actRest">${actLine(act)}</i></span><span class="go">Continue ›</span></a>` : ''}
      <div class="wk-links">
        <a href="#/workout/list" class="wk-link primary" id="toWorkouts">${icons.dumb}<b>Workouts</b><span>${state.workouts.length}</span><i>›</i></a>
        <a href="#/workout/moves" class="wk-link" id="toMoves">${icons.dumb.replace('M6 7v10M18 7v10M3 10v4M21 10v4M6 12h12', 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01')}<b>Moves</b><span>${state.moves.filter((m) => !m.archived).length}</span><i>›</i></a>
      </div>
      <section class="wk-card" aria-label="Last 14 days">
        <div class="wk-card-head"><b>Last 14 days</b><span id="total14">${total} workout${total === 1 ? '' : 's'}</span></div>
        ${week(0)}${week(7)}
        <div class="day-box" id="dayBox"><b class="db-date">${selName}</b>${daySum}</div>
      </section>
      <section class="wk-current">
        <div class="wk-sec-head"><b>Current</b><span>quick start</span></div>
        ${current.length ? `<ul class="wlist" id="curList">${current.map((w) => workoutCard(w, { menu: false })).join('')}</ul>`
          : `<p class="hint">Mark workouts as <b>Current</b> in Workouts to start them from here.${state.workouts.length ? '' : ' Start by adding a few moves, then create a workout.'}</p>`}
      </section>`;
    $('wkSettings').onclick = openSettings;
    view.querySelectorAll('.dgrid').forEach((g) => { g.onclick = (ev) => { const b = ev.target.closest('[data-day]'); if (b && !b.disabled) { selDay = b.dataset.day; draw(); } }; });
    if ($('curList')) wireCards($('curList'));
  };
  draw();
  return { update: draw, destroy() { clearInterval(restTick); } };
}

// =========================================================
// Workouts list
// =========================================================
let listType = 'all', tagCur = false, tagPrev = false;
export function mountWorkoutList(view) {
  const draw = () => {
    const tagged = tagCur || tagPrev;
    const list = state.workouts
      .filter((w) => listType === 'all' || w.type === listType)
      .filter((w) => !tagged || (tagCur && w.current) || (tagPrev && w.previous))
      .sort((a, b) => (b.current - a.current) || (a.previous - b.previous) || a.name.localeCompare(b.name));
    view.innerHTML = `
      ${subhead('Workouts', `${list.length} shown`, `<a class="icon-btn" href="#/workout/edit/new" id="newWorkout" aria-label="Create a workout">${icons.plus}</a>`)}
      ${chipRow('typeChips', listType)}
      <div class="wchips" id="tagChips" role="group" aria-label="Tags">
        <button class="wchip tag cur${tagCur ? ' on' : ''}" data-tag="cur" aria-pressed="${tagCur}">● Current</button>
        <button class="wchip tag prev${tagPrev ? ' on' : ''}" data-tag="prev" aria-pressed="${tagPrev}">◷ Previous</button>
      </div>
      ${list.length ? `<ul class="wlist" id="wList">${list.map((w) => workoutCard(w)).join('')}</ul>`
        : `<div class="empty">${state.workouts.length ? 'No workouts match.' : 'No workouts yet.'}<br><a class="btn primary wk" href="#/workout/edit/new" id="emptyCreate">+ Create a workout</a></div>`}`;
    wireBack();
    $('typeChips').onclick = (ev) => { const b = ev.target.closest('[data-v]'); if (b) { listType = b.dataset.v; draw(); } };
    $('tagChips').onclick = (ev) => {
      const b = ev.target.closest('[data-tag]'); if (!b) return;
      if (b.dataset.tag === 'cur') tagCur = !tagCur; else tagPrev = !tagPrev;
      draw();
    };
    if ($('wList')) wireCards($('wList'));
  };
  draw();
  return { update: draw, destroy() {} };
}

// =========================================================
// Workout editor (also opened by Duplicate)
// =========================================================
export function mountWorkoutEdit(view, params = []) {
  const id = params[0];
  const src = id && id !== 'new' ? workoutById(id) : null;
  if (id && id !== 'new' && !src) { view.innerHTML = `${subhead('Workout', '')}<p class="empty">This workout isn't here any more.</p>`; wireBack(); return { update() {}, destroy() {} }; }
  const draft = src ? JSON.parse(JSON.stringify(src)) : { name: '', type: 'push', current: false, previous: false, blocks: [] };
  let dirty = false;

  const itemHTML = (it, bi, ii) => {
    const m = moveById(it.moveId);
    const time = m ? m.mode === 'time' : false;
    return `<div class="we-item" data-b="${bi}" data-i="${ii}">
      <div class="we-iname">${(m ? m.types : []).map(tdot).join('')}<b>${m ? esc(m.name) : 'Move removed'}</b>${m && m.side ? '<span class="muted">each side</span>' : ''}
        <button class="mini-x" data-act="rmItem" aria-label="Remove ${m ? esc(m.name) : 'move'}">×</button></div>
      <div class="we-fields">
        <label class="fbox"><span>${time ? 'Time (s)' : 'Reps'}</span><input type="number" inputmode="numeric" min="1" data-f="${time ? 'secs' : 'reps'}" value="${time ? it.secs : it.reps}" aria-label="${time ? 'Seconds' : 'Reps'} for ${m ? esc(m.name) : 'move'}"></label>
        <label class="fbox"><span>Tempo</span><input type="text" inputmode="numeric" maxlength="8" data-f="tempo" value="${esc(it.tempo || '')}" placeholder="—" aria-label="Tempo for ${m ? esc(m.name) : 'move'}"></label>
        <label class="fbox"><span>Weight kg</span><input type="number" inputmode="decimal" min="0" step="0.5" data-f="kg" value="${it.kg || ''}" placeholder="—" aria-label="Extra weight for ${m ? esc(m.name) : 'move'}"></label>
      </div></div>`;
  };
  const blockHTML = (b, bi) => `
    <li class="we-block${b.items.length > 1 ? ' superset' : ''}" data-b="${bi}">
      <div class="we-bhead">${b.items.length > 1 ? '<span class="ss-tag">SUPERSET · NO REST BETWEEN</span>' : '<span></span>'}
        <span class="we-order"><button data-act="up" aria-label="Move up" ${bi === 0 ? 'disabled' : ''}>${icons.up}</button><button data-act="down" aria-label="Move down" ${bi === draft.blocks.length - 1 ? 'disabled' : ''}>${icons.down}</button></span></div>
      ${b.items.map((it, ii) => itemHTML(it, bi, ii)).join('')}
      <button class="we-addto" data-act="addTo">+ Add to superset</button>
      <div class="we-fields bf">
        <label class="fbox"><span>Sets</span><input type="number" inputmode="numeric" min="1" max="20" data-bf="sets" value="${b.sets}" aria-label="Sets"></label>
        <label class="fbox"><span>Rest · sets</span><input type="number" inputmode="numeric" min="0" step="5" data-bf="rest" value="${b.rest}" aria-label="Rest between sets in seconds"></label>
        <label class="fbox"><span>Rest after</span><input type="number" inputmode="numeric" min="0" step="5" data-bf="after" value="${b.after}" aria-label="Rest after this move in seconds"></label>
      </div>
    </li>`;
  const briefHTML = () => { const b = brief(draft.blocks); return `<span><b>${b.moves}</b>moves</span><span><b>${b.sets}</b>sets</span><span><b>~${b.min}</b>min</span>`; };

  const draw = () => {
    if (isSheetOpen()) return;          // the move picker is open; it redraws us when done
    view.innerHTML = `
      ${subhead(src ? 'Edit workout' : 'New workout', '', `<button class="save-btn" id="saveW">Save</button>`, '/workout/list')}
      <div class="we-top">
        <label class="sr-only" for="wName">Name</label>
        <input id="wName" class="text-in big" type="text" maxlength="40" placeholder="Name, e.g. Push · Level 2" value="${esc(draft.name)}" autocomplete="off">
        ${chipRow('wType', draft.type, { all: false })}
        <div class="wchips" id="wTags" role="group" aria-label="Tags">
          <button class="wchip tag cur${draft.current ? ' on' : ''}" data-tag="current" aria-pressed="${draft.current}">● Current</button>
          <button class="wchip tag prev${draft.previous ? ' on' : ''}" data-tag="previous" aria-pressed="${draft.previous}">◷ Previous</button>
        </div>
        <div class="wbrief" id="wBrief">${briefHTML()}</div>
      </div>
      <ul class="we-blocks" id="blocks">${draft.blocks.map(blockHTML).join('') || '<li class="empty small">No moves yet. Add some below.</li>'}</ul>
      <div class="we-add">
        <button class="dash-btn" id="addMoves">+ Add a move</button>
        <button class="dash-btn ss" id="addSuperset">+ Superset</button>
      </div>
      <p class="hint center">Rest · sets is between sets. Rest after is before the next move.</p>
      ${src ? `<button class="btn danger wide" id="delW">Delete workout</button>` : ''}`;
    wireBack();
    $('backBtn').onclick = () => {
      if (dirty && !confirmLeave()) return;
      goBack('/workout/list');
    };
    $('wName').oninput = () => { draft.name = $('wName').value; dirty = true; };
    $('wType').onclick = (ev) => { const b = ev.target.closest('[data-v]'); if (b) { draft.type = b.dataset.v; dirty = true; draw(); } };
    $('wTags').onclick = (ev) => { const b = ev.target.closest('[data-tag]'); if (b) { draft[b.dataset.tag] = !draft[b.dataset.tag]; dirty = true; draw(); } };
    const list = $('blocks');
    list.oninput = (ev) => {
      const inp = ev.target; const li = inp.closest('[data-b]'); if (!li) return;
      const b = draft.blocks[Number(li.dataset.b)];
      if (inp.dataset.bf) b[inp.dataset.bf] = Number(inp.value) || 0;
      if (inp.dataset.f) {
        const it = b.items[Number(inp.closest('[data-i]').dataset.i)];
        it[inp.dataset.f] = inp.dataset.f === 'tempo' ? inp.value.trim() : Number(inp.value) || 0;
      }
      dirty = true;
      $('wBrief').innerHTML = briefHTML();
    };
    list.onclick = (ev) => {
      const btn = ev.target.closest('[data-act]'); if (!btn) return;
      const bi = Number(btn.closest('[data-b]').dataset.b);
      const act = btn.dataset.act;
      if (act === 'up' && bi > 0) [draft.blocks[bi - 1], draft.blocks[bi]] = [draft.blocks[bi], draft.blocks[bi - 1]];
      else if (act === 'down' && bi < draft.blocks.length - 1) [draft.blocks[bi + 1], draft.blocks[bi]] = [draft.blocks[bi], draft.blocks[bi + 1]];
      else if (act === 'rmItem') {
        const ii = Number(btn.closest('[data-i]').dataset.i);
        draft.blocks[bi].items.splice(ii, 1);
        if (!draft.blocks[bi].items.length) draft.blocks.splice(bi, 1);
      } else if (act === 'addTo') {
        openMovePicker({ type: draft.type, superset: false, label: 'Add to this superset', onPick: (ids) => { ids.forEach((mid) => draft.blocks[bi].items.push(itemFor(moveById(mid)))); dirty = true; } , onDone: draw });
        return;
      } else return;
      dirty = true;
      draw();
    };
    const pick = (together) => openMovePicker({
      type: draft.type, superset: together,
      onPick: (ids, asOne) => {
        const items = ids.map((mid) => itemFor(moveById(mid)));
        if (asOne) draft.blocks.push(newBlock(items));
        else items.forEach((it) => draft.blocks.push(newBlock([it])));
        dirty = true;
      },
      onDone: draw
    });
    $('addMoves').onclick = () => pick(false);
    $('addSuperset').onclick = () => pick(true);
    $('saveW').onclick = async () => {
      if (!draft.name.trim()) { showToast('Give the workout a name'); $('wName').focus(); return; }
      const w = await saveWorkout(draft);
      dirty = false;
      showToast(`Saved ${w.name}`);
      goBack('/workout/list');
    };
    if ($('delW')) $('delW').onclick = async () => {
      await deleteWorkout(src.id);
      showToast(`Deleted ${src.name}`, { undo: () => restoreItem(src.id) });
      dirty = false;
      goBack('/workout/list');
    };
  };
  const confirmLeave = () => window.confirm('Leave without saving your changes?');
  draw();
  return { update: draw, destroy() {} };
}

// =========================================================
// Move picker (sheet): pick one or more moves
// onPick(ids, asSuperset), then onDone() after the sheet closes
// =========================================================
export function openMovePicker({ type = 'all', superset = false, label = 'Add moves', onPick, onDone, preselect = [] }) {
  let ptype = type, q = '';
  const picked = new Set(preselect);
  openSheet(`
    <div class="sheet-head"><h2>${esc(label)}</h2><button class="link-btn" id="pickNew">+ New move</button></div>
    <input id="pickSearch" class="text-in" type="search" placeholder="Search your moves" aria-label="Search your moves" autocomplete="off">
    <div id="pickTypes"></div>
    <ul class="pick-list" id="pickList"></ul>
    <div class="btn-row" id="pickBtns"></div>`, {
    label,
    onClose: () => { onDone && setTimeout(onDone, 0); },
    onMount: () => {
      const draw = () => {
        $('pickTypes').innerHTML = chipRow('pickTypeChips', ptype);
        const list = state.moves.filter((m) => !m.archived)
          .filter((m) => ptype === 'all' || m.types.includes(ptype))
          .filter((m) => !q || m.name.toLowerCase().includes(q));
        $('pickList').innerHTML = list.length ? list.map((m) => `
          <li><button class="pick-row${picked.has(m.id) ? ' on' : ''}" data-pick="${m.id}" aria-pressed="${picked.has(m.id)}">
            <span class="box">${picked.has(m.id) ? '✓' : ''}</span>
            <span class="pr-text"><b>${esc(m.name)}</b><small>${moveMeta(m)}</small></span>
            <span class="dots">${m.types.map(tdot).join('')}</span></button></li>`).join('')
          : `<li class="empty small">${state.moves.length ? 'No moves match.' : 'No moves yet — tap “+ New move”.'}</li>`;
        const n = picked.size;
        $('pickBtns').innerHTML = superset
          ? `<button class="btn" data-close>Cancel</button><button class="btn primary wk" id="pickAdd" ${n < 1 ? 'disabled' : ''}>${n > 1 ? `Add ${n} as superset` : n === 1 ? 'Add 1 move' : 'Pick moves'}</button>`
          : `<button class="btn" id="pickSs" ${n < 2 ? 'disabled' : ''}>Add as superset</button><button class="btn primary wk" id="pickAdd" ${n < 1 ? 'disabled' : ''}>${n ? `Add ${n} move${n === 1 ? '' : 's'}` : 'Pick moves'}</button>`;
        $('pickTypeChips').onclick = (ev) => { const b = ev.target.closest('[data-v]'); if (b) { ptype = b.dataset.v; draw(); } };
        $('pickBtns').querySelectorAll('[data-close]').forEach((b) => { b.onclick = () => closeSheet(); });
        if ($('pickAdd')) $('pickAdd').onclick = () => { if (picked.size) { onPick([...picked], superset); closeSheet(); } };
        if ($('pickSs')) $('pickSs').onclick = () => { if (picked.size > 1) { onPick([...picked], true); closeSheet(); } };
      };
      $('pickList').onclick = (ev) => {
        const b = ev.target.closest('[data-pick]'); if (!b) return;
        const id = b.dataset.pick;
        if (picked.has(id)) picked.delete(id); else picked.add(id);
        draw();
      };
      $('pickSearch').oninput = () => { q = $('pickSearch').value.trim().toLowerCase(); draw(); };
      $('pickNew').onclick = () => openMoveSheet(null, {
        types: ptype !== 'all' ? [ptype] : [],
        onSaved: (m) => openMovePicker({ type, superset, label, onPick, onDone, preselect: [...picked, m.id] }),
        onCancel: () => openMovePicker({ type, superset, label, onPick, onDone, preselect: [...picked] })
      });
      draw();
    }
  });
}

export function moveMeta(m) {
  const parts = [m.types.map((t) => WTYPES[t].name).join(' + '), m.mode === 'time' ? `${m.secs} s hold` : `${m.reps} reps`];
  if (m.side) parts.push('each side');
  if (m.tempo) parts.push(m.tempo);
  if (m.kg) parts.push(kgText(m.kg));
  return parts.join(' · ');
}

// =========================================================
// Moves page
// =========================================================
let mType = 'all', mLiked = false, mArchived = false, mQuery = '';
export function mountMoves(view) {
  const draw = () => {
    const active = state.moves.filter((m) => !m.archived);
    const archived = state.moves.filter((m) => m.archived);
    const src = mArchived ? archived : active;
    const list = src.filter((m) => mType === 'all' || m.types.includes(mType))
      .filter((m) => !mLiked || m.liked)
      .filter((m) => !mQuery || m.name.toLowerCase().includes(mQuery));
    view.innerHTML = `
      ${subhead(mArchived ? 'Archived moves' : 'Moves', mArchived ? 'Bring one back to use it again' : `${active.length} move${active.length === 1 ? '' : 's'}`)}
      <input id="moveSearch" class="text-in search" type="search" placeholder="Search moves" aria-label="Search moves" value="${esc(mQuery)}" autocomplete="off">
      ${chipRow('mTypes', mType)}
      <div class="wchips" role="group" aria-label="Liked"><button class="wchip tag liked${mLiked ? ' on' : ''}" id="likedChip" aria-pressed="${mLiked}">♥ Liked</button></div>
      <ul class="move-list" id="moveList">${list.map((m) => {
        const uses = moveUses(m.id);
        return `<li class="move-row" data-move="${m.id}">
          <button class="mr-main" data-edit="${m.id}" aria-label="Edit ${esc(m.name)}">
            <span class="mr-ico" style="background:${typeColor(m.types[0])}22">${m.types.map(tdot).join('')}</span>
            <span class="mr-text"><b>${esc(m.name)}</b><small>${moveMeta(m)}</small></span>
            ${uses ? `<span class="mr-uses">in ${uses}</span>` : ''}
          </button>
          ${mArchived ? `<button class="pill small" data-unarchive="${m.id}">Bring back</button>`
            : `<button class="mr-like" data-like="${m.id}" aria-pressed="${m.liked}" aria-label="${m.liked ? 'Unlike' : 'Like'} ${esc(m.name)}">${icons.heart(m.liked)}</button>`}
        </li>`; }).join('') || `<li class="empty">${src.length ? 'No moves match.' : mArchived ? 'Nothing archived.' : 'No moves yet. Add your first one.'}</li>`}</ul>
      ${!mArchived && archived.length ? `<button class="link-btn center" id="showArchived">Archived · ${archived.length} ›</button>` : ''}
      ${mArchived ? '' : `<button class="fab wk" id="newMove">${icons.plus} New move</button>`}`;
    wireBack();
    if (mArchived) $('backBtn').onclick = () => { mArchived = false; draw(); };
    $('moveSearch').oninput = () => {
      mQuery = $('moveSearch').value.trim().toLowerCase();
      draw();
      const s = $('moveSearch'); s.focus(); s.setSelectionRange(s.value.length, s.value.length);
    };
    $('mTypes').onclick = (ev) => { const b = ev.target.closest('[data-v]'); if (b) { mType = b.dataset.v; draw(); } };
    $('likedChip').onclick = () => { mLiked = !mLiked; draw(); };
    $('moveList').onclick = async (ev) => {
      const like = ev.target.closest('[data-like]');
      if (like) { const m = moveById(like.dataset.like); await saveMove({ ...m, liked: !m.liked }); return; }
      const un = ev.target.closest('[data-unarchive]');
      if (un) { const m = moveById(un.dataset.unarchive); await saveMove({ ...m, archived: false }); showToast(`${m.name} is back`); return; }
      const ed = ev.target.closest('[data-edit]');
      if (ed) openMoveSheet(moveById(ed.dataset.edit));
    };
    if ($('showArchived')) $('showArchived').onclick = () => { mArchived = true; draw(); };
    if ($('newMove')) $('newMove').onclick = () => openMoveSheet(null, { types: mType !== 'all' ? [mType] : [] });
  };
  draw();
  return { update: () => { if (document.activeElement?.id !== 'moveSearch') draw(); }, destroy() { mArchived = false; } };
}

// =========================================================
// New / edit a move (sheet)
// =========================================================
export function openMoveSheet(move, { types = [], onSaved, onCancel } = {}) {
  const m = move ? { ...move } : { name: '', types: types.length ? types : ['push'], mode: 'reps', side: false, reps: 8, secs: 30, tempo: '', kg: 0, note: '', liked: false };
  const uses = move ? moveUses(move.id) : 0;
  let saved = false;
  openSheet(`
    <div class="sheet-head"><h2>${move ? 'Edit move' : 'New move'}</h2><button class="icon-btn" data-close aria-label="Close">${icons.close}</button></div>
    <div class="mv-form">
      <label class="fl">Name<input id="mvName" class="text-in" type="text" maxlength="40" value="${esc(m.name)}" placeholder="e.g. Diamond push-ups" autocomplete="off"></label>
      <div class="fl"><span>Types · pick one or more</span><div class="wchips flat" id="mvTypes" role="group" aria-label="Types"></div></div>
      <div class="fl"><span>Counted in</span><div class="seg2" role="group" aria-label="Counted in"><button id="modeReps" data-mode="reps">Reps</button><button id="modeTime" data-mode="time">Time (hold)</button></div></div>
      <label class="check"><input type="checkbox" id="mvSide" ${m.side ? 'checked' : ''}><span><b>Each leg / each arm</b><small>"8 reps" means 8 on each side</small></span></label>
      <div class="mv-two">
        <label class="fl"><span id="amtLabel">Default reps</span><input id="mvAmt" class="text-in" type="number" inputmode="numeric" min="1"></label>
        <label class="fl">Tempo (optional)<input id="mvTempo" class="text-in" type="text" inputmode="numeric" maxlength="8" value="${esc(m.tempo)}" placeholder="2010"></label>
      </div>
      <p class="hint">2010 = 2 s down · 0 s pause · 1 s up · 0 s pause</p>
      <label class="fl">Extra weight (kg, optional)<input id="mvKg" class="text-in" type="number" inputmode="decimal" min="0" step="0.5" value="${m.kg || ''}" placeholder="— bodyweight"></label>
      <label class="fl">Note (optional)<textarea id="mvNote" class="text-in" rows="2" maxlength="300" placeholder="How to do it">${esc(m.note)}</textarea></label>
      <label class="check"><input type="checkbox" id="mvLiked" ${m.liked ? 'checked' : ''}><span><b>♥ Liked</b></span></label>
      <button class="btn primary wk" id="saveMove">Save move</button>
      ${move ? (move.archived ? `<button class="btn" id="archiveMove">Bring back</button>`
        : uses ? `<button class="btn danger" id="archiveMove">Archive move</button><p class="hint">Used in ${uses} workout${uses === 1 ? '' : 's'}, so it can't be deleted. Archived moves leave your lists; workouts and logs keep them.</p>`
          : `<button class="btn danger" id="deleteMove">Delete move</button>`) : ''}
    </div>`, {
    label: move ? 'Edit move' : 'New move',
    onClose: () => { if (!saved && onCancel) setTimeout(onCancel, 0); },
    onMount: () => {
      const syncTypes = () => {
        $('mvTypes').innerHTML = WTYPE_IDS.map((t) => `<button class="wchip${m.types.includes(t) ? ' on' : ''}" data-t="${t}" aria-pressed="${m.types.includes(t)}" style="--c:${WTYPES[t].color}"><i style="background:${WTYPES[t].color}"></i>${WTYPES[t].name}</button>`).join('');
      };
      const syncMode = () => {
        $('modeReps').classList.toggle('on', m.mode === 'reps'); $('modeReps').setAttribute('aria-pressed', m.mode === 'reps');
        $('modeTime').classList.toggle('on', m.mode === 'time'); $('modeTime').setAttribute('aria-pressed', m.mode === 'time');
        $('amtLabel').textContent = m.mode === 'time' ? 'Default time (s)' : 'Default reps';
        $('mvAmt').value = m.mode === 'time' ? m.secs : m.reps;
      };
      $('mvTypes').onclick = (ev) => {
        const b = ev.target.closest('[data-t]'); if (!b) return;
        const t = b.dataset.t;
        if (m.types.includes(t)) { if (m.types.length > 1) m.types = m.types.filter((x) => x !== t); }
        else m.types = [...m.types, t];
        syncTypes();
      };
      [$('modeReps'), $('modeTime')].forEach((b) => { b.onclick = () => { readAmt(); m.mode = b.dataset.mode; syncMode(); }; });
      const readAmt = () => { const v = Number($('mvAmt').value) || 0; if (v > 0) { if (m.mode === 'time') m.secs = v; else m.reps = v; } };
      $('saveMove').onclick = async () => {
        m.name = $('mvName').value.trim();
        if (!m.name) { showToast('Give the move a name'); $('mvName').focus(); return; }
        readAmt();
        Object.assign(m, { side: $('mvSide').checked, tempo: $('mvTempo').value.trim(), kg: Number($('mvKg').value) || 0, note: $('mvNote').value, liked: $('mvLiked').checked });
        const out = await saveMove(m);
        saved = true;
        if (onSaved) onSaved(out); else { closeSheet(); showToast(`Saved ${out.name}`); }
      };
      if ($('archiveMove')) $('archiveMove').onclick = async () => {
        const back = !!move.archived;
        await saveMove({ ...move, archived: !back });
        saved = true; closeSheet();
        showToast(back ? `${move.name} is back` : `Archived ${move.name}`, back ? {} : { undo: () => saveMove({ ...move, archived: false }) });
      };
      if ($('deleteMove')) $('deleteMove').onclick = async () => {
        const d = await deleteMove(move.id);
        saved = true; closeSheet();
        if (d) showToast(`Deleted ${move.name}`, { undo: () => restoreItem(move.id) });
      };
      syncTypes(); syncMode();
    }
  });
}
