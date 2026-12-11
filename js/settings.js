// =========================================================
// Settings page (Update 8), plus Trash and Backup sheets.
// =========================================================
import { state, setSetting, setRunGoal, setRideGoal, restoreItem, reloadAll, WTYPES, WTYPE_IDS } from './state.js';
import { applyTheme, THEMES } from './themes.js';
import * as db from './db.js';
import { $, esc, icons, hhmm, openSheet, closeSheet, showToast, goBack } from './ui.js';
import { saveBackup, loadBackup } from './backup.js';
import { safety, askPersist, checkPersisted, lastBackupText, backupDue } from './safety.js';
import { APP, APP_VERSION } from './config.js';

const head = (title) =>
  `<div class="sheet-head"><h2>${title}</h2><button class="icon-btn" data-close aria-label="Close">${icons.close}</button></div>`;

// Update 8: Settings is its own page (#/settings), reached from the gear on every tab.
export function openSettings() { location.hash = '#/settings'; }

const START_PAGES = [['workout', 'Workout'], ['running', 'Running'], ['cycling', 'Cycling']];
const box = (id, title, dot, body, sub = '') =>
  `<section class="set-box" id="${id}" aria-labelledby="${id}-h"><div class="set-head"><i class="set-dot ${dot}"></i><h2 id="${id}-h">${title}</h2>${sub ? `<span>${sub}</span>` : ''}</div>${body}</section>`;
const numRow = (id, label, value, unit, attrs) =>
  `<div class="set-row"><label for="${id}">${label}</label><div class="num"><input id="${id}" type="number" inputmode="decimal" value="${value}" ${attrs}><span>${unit}</span></div></div>`;

export function mountSettings(view) {
  let alive = true;                       // false once you leave the page
  const draw = async () => {
    const s = state.settings;
    const trashCount = (await db.trashList()).length;
    if (!alive) return;                   // you left while the Trash was being counted
    const due = backupDue();
    view.innerHTML = `
    <header class="log-head">
      <a class="icon-btn" href="#/workout" id="setBack" aria-label="Back">${icons.back}</a>
      <div><h1>Settings</h1></div>
    </header>
    <div class="settings">
    ${box('setData', 'Your data', 'amber', `
      <div class="backup-card ${due ? 'due' : ''}">
        <div class="bc-top">${icons.backup}<div><b>Back up now</b><span id="lastBackup">Last backup: ${lastBackupText()}</span></div></div>
        <div class="bc-btns">
          <button class="btn bc-save" id="saveBk">Save to Drive / Files</button>
          <label class="btn bc-load">Load a backup<input type="file" id="loadBk" accept="application/json,.json" class="hidden"></label>
        </div>
      </div>
      <div class="set-row"><div><b>Protected from clean-up</b><small>Chrome won't clear it to free space</small></div><span id="persistState">Checking…</span></div>
      <button class="set-row link" id="openTrash"><div><b>Trash</b><small>Deleted runs, rides, moves, workouts and logs · 30 days</small></div><span>${trashCount} item${trashCount === 1 ? '' : 's'} ›</span></button>
      <p class="hint">Saved in Chrome at <b>${esc(location.host)}</b>. Clearing Chrome's data for this site clears every app at this address, so keep backups.</p>`)}
    ${box('setGeneral', 'General', 'grey', `
      <div class="themes" id="themePick">${THEMES.map((t) => `
        <button class="theme-chip ${s.theme === t.id ? 'on' : ''}" data-theme-pick="${t.id}" aria-pressed="${s.theme === t.id}" aria-label="${t.name} theme">
          <span class="swatch" style="background:${t.bg}"><i style="background:${t.water}"></i><i style="background:${t.extra}"></i></span>${t.name}
        </button>`).join('')}</div>
      <div class="set-row"><label for="startIn"><b>Start page</b><small>The tab the app opens on</small></label>
        <select id="startIn">${START_PAGES.map(([v, n]) => `<option value="${v}" ${(s.startPage || 'workout') === v ? 'selected' : ''}>${n}</option>`).join('')}</select></div>`, 'Theme · for every page')}
    ${box('setRun', 'Running', 'run', `
      ${numRow('runGoalIn', 'Weekly goal', s.runGoal, 'km', 'min="1" max="200" step="1"')}
      ${numRow('runBonusIn', 'Bonus lap', s.runBonus, 'km', 'min="1" max="100" step="1"')}
      <p class="hint">A new goal counts from this week. Past weeks keep theirs.</p>`)}
    ${box('setRide', 'Cycling', 'ride', `
      ${numRow('rideGoalIn', 'Weekly goal', s.rideGoal, 'km', 'min="1" max="1000" step="5"')}
      ${numRow('rideBonusIn', 'Bonus ring', s.rideBonus, 'km', 'min="1" max="500" step="5"')}
      <p class="hint">Indoor and outdoor rides both count.</p>`)}
    ${box('setWorkout', 'Workout', 'wk', `
      <div class="set-row"><span>Types</span><span class="type-legend">${WTYPE_IDS.map((t) => `<span><i style="background:${WTYPES[t].color}"></i>${WTYPES[t].name}</span>`).join('')}</span></div>
      <a class="set-row link" href="#/workout/list" id="setWorkouts"><span>Workouts</span><b>${state.workouts.length} ›</b></a>
      <a class="set-row link" href="#/workout/moves" id="setMoves"><span>Moves<small>${state.moves.filter((m) => m.archived).length} archived · in the Moves page</small></span><b>${state.moves.filter((m) => !m.archived).length} ›</b></a>`)}
    <p class="hint center">Water, to-dos and notes are in the <a href="../tracker-app/">Tracker app</a>.</p>
    ${box('setAbout', 'About', 'grey', `<div class="set-row"><span>Version</span><b id="appVersion">${esc(APP_VERSION)}</b></div>`)}
    </div>`;
    wire(s);
  };

  function wire(s) {
    $('setBack').onclick = (e) => { e.preventDefault(); goBack('/workout'); };
    // your data
    $('saveBk').onclick = async () => {
      const name = await saveBackup({ useShare: true });
      if (!name) return;
      await reloadAll();
      showToast(`Saved ${name}`);
    };
    $('loadBk').onchange = () => loadFromInput($('loadBk'));
    $('openTrash').onclick = openTrash;
    const showPersist = () => {
      const el = $('persistState'); if (!el) return;
      if (safety.persisted) { el.textContent = 'On ✓'; el.className = 'ok'; return; }
      el.innerHTML = safety.supported ? '<button class="pill" id="askPersist">Turn on</button>' : 'Not available';
      const b = $('askPersist');
      if (b) b.onclick = async () => { const ok = await askPersist(); showPersist(); if (!ok) showToast('Chrome said not yet. Installing the app to your home screen usually allows it.'); };
    };
    checkPersisted().then(showPersist);
    // general
    $('themePick').onclick = (ev) => {
      const b = ev.target.closest('[data-theme-pick]');
      if (!b) return;
      setSetting('theme', b.dataset.themePick);
      applyTheme(b.dataset.themePick);
      $('themePick').querySelectorAll('[data-theme-pick]').forEach((x) => {
        const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-pressed', on);
      });
    };
    $('startIn').onchange = () => setSetting('startPage', $('startIn').value);
    // running
    $('runGoalIn').onchange = () => {
      const v = Math.round(Number($('runGoalIn').value) * 10) / 10;
      if (v >= 1 && v <= 200) setRunGoal({ goal: v }); else { $('runGoalIn').value = s.runGoal; showToast('Pick a goal between 1 and 200 km'); }
    };
    $('runBonusIn').onchange = () => {
      const v = Math.round(Number($('runBonusIn').value) * 10) / 10;
      if (v >= 1 && v <= 100) setRunGoal({ bonus: v }); else { $('runBonusIn').value = s.runBonus; showToast('Pick a bonus lap between 1 and 100 km'); }
    };
    // cycling
    $('rideGoalIn').onchange = () => {
      const v = Math.round(Number($('rideGoalIn').value) * 10) / 10;
      if (v >= 1 && v <= 1000) setRideGoal({ goal: v }); else { $('rideGoalIn').value = s.rideGoal; showToast('Pick a goal between 1 and 1000 km'); }
    };
    $('rideBonusIn').onchange = () => {
      const v = Math.round(Number($('rideBonusIn').value) * 10) / 10;
      if (v >= 1 && v <= 500) setRideGoal({ bonus: v }); else { $('rideBonusIn').value = s.rideBonus; showToast('Pick a bonus ring between 1 and 500 km'); }
    };
  }

  // redraw on changes, but never while a number is being typed
  let pending = false;
  const update = () => {
    const a = document.activeElement;
    if (a && a.tagName === 'INPUT' && (a.type === 'number' || a.type === 'text') && view.contains(a)) { pending = true; return; }
    draw();
  };
  const onBlur = (e) => { if (pending && e.target.tagName === 'INPUT') { pending = false; setTimeout(draw, 0); } };
  view.addEventListener('focusout', onBlur);
  draw();
  return { update, destroy: () => { alive = false; view.removeEventListener('focusout', onBlur); } };
}

async function loadFromInput(input) {
  const file = input.files[0];
  if (!file) return;
  if (!window.confirm('Replace all your data with this backup?')) { input.value = ''; return; }
  try {
    const n = await loadBackup(file);
    await reloadAll();
    closeSheet();
    showToast(`Backup loaded · ${n}`);
  } catch (e) {
    input.value = '';
    showToast(e.message || 'Could not load that file');
  }
}

async function openTrash() {
  const items = (await db.trashList()).sort((a, b) => b.deletedAt - a.deletedAt);
  const daysLeft = (t) => Math.max(0, 30 - Math.floor((Date.now() - t.deletedAt) / 864e5));
  const when = (t) => `${new Date(t.ts).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} ${hhmm(t.ts)}`;
  const rows = items.map((t) => `
    <li class="entry">
      <div class="ico ${t.kind === 'run' ? 'run' : t.kind === 'ride' ? 'ride' : 'wk'}">${t.kind === 'run' ? icons.run : t.kind === 'ride' ? icons.bike : icons.dumb}</div>
      <div class="what"><b>${t.kind === 'move' ? `Move · ${esc(t.name)}` : t.kind === 'workout' ? `Workout · ${esc(t.name)}` : t.kind === 'session' ? `Log · ${esc(t.name)}` : t.kind === 'run' ? `${Number(t.km).toFixed(1)} km run` : t.kind === 'ride' ? `${Number(t.km).toFixed(1)} km ride` : ''}</b><span>${when(t)} · ${daysLeft(t)} days left</span></div>
      <button class="restore" data-restore="${t.id}">Restore</button>
    </li>`).join('');
  openSheet(`
    ${head('Trash')}
    <ul class="entries" id="trashList">${rows || '<li class="empty">Trash is empty.</li>'}</ul>
    ${items.length ? '<button class="btn danger" id="emptyTrash">Empty Trash now</button>' : ''}`, {
    label: 'Trash',
    onMount: () => {
      $('trashList').onclick = async (ev) => {
        const b = ev.target.closest('[data-restore]');
        if (!b) return;
        const t = await restoreItem(b.dataset.restore);
        b.closest('li').remove();
        if (t && ['move', 'workout', 'session'].includes(t.kind)) { showToast(`Restored ${t.name}`); return; }
        if (t) showToast(`Restored the ${Number(t.km).toFixed(1)} km ${t.kind === 'ride' ? 'ride' : 'run'}`);
        if (!$('trashList').children.length) $('trashList').innerHTML = '<li class="empty">Trash is empty.</li>';
      };
      const empty = $('emptyTrash');
      if (empty) empty.onclick = async () => {
        if (!window.confirm('Delete everything in the Trash for good?')) return;
        await db.emptyTrash();
        closeSheet();
        showToast('Trash emptied');
      };
    }
  });
}

export function openBackup() {
  openSheet(`
    ${head('Backup')}
    <p style="margin:0;color:var(--text-2);font-size:14px;line-height:1.5">Save a backup file before big updates. Loading a backup replaces everything in the app with what's in the file.</p>
    <button class="btn primary" id="sheetSaveBk">Save to Drive / Files</button>
    <label class="btn" style="display:flex;align-items:center;justify-content:center;cursor:pointer">Load a backup…<input type="file" id="sheetLoadBk" accept="application/json,.json" class="hidden"></label>`, {
    label: 'Backup',
    onMount: () => {
      $('sheetSaveBk').onclick = async () => {
        const name = await saveBackup({ useShare: true });
        if (!name) return;
        closeSheet();
        await reloadAll();
        showToast(`Saved ${name}`);
      };
      $('sheetLoadBk').onchange = () => loadFromInput($('sheetLoadBk'));
    }
  });
}
