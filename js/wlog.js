// =========================================================
// Logging a workout (Update 10)
//   #/workout/do/SESSION        tick each set, change anything as you go
//   #/workout/session/SESSION   the summary (right after finishing, or later)
// A session is a copy of the workout, so changing it here never touches
// the saved workout — unless you choose "Update the workout" at the end.
// Past logs never change.
// =========================================================
import {
  state, moveById, workoutById, sessionById, saveSession, deleteSession, sessionChanges, applySessionToWorkout,
  sessionStats, itemFor, newBlock, restoreItem, restNow, mmss
} from './state.js';
import { $, esc, icons, hhmm, openSheet, closeSheet, showToast, goBack } from './ui.js';
import { tdot, targetText, openMovePicker, workoutCard, startWorkout, closeThen } from './workout.js';

const unit = (it) => (it.mode === 'time' ? 's' : '');
const target = (it) => (it.mode === 'time' ? it.secs : it.reps);
const kgTxt = (kg) => (kg ? `+${kg} kg` : '');
const liveBlocks = (x) => x.blocks.filter((b) => !b.removed);
const isDone = (b) => b.skipped || b.log.length >= b.sets;

// Update 12: the rest box, counting up since the last ticked set
function restBox(x) {
  const r = restNow(x);
  if (!r) return '';
  const label = r.over ? 'Rested · ready when you are' : (r.between ? 'Resting before this move' : 'Resting');
  const pct = r.goal ? Math.min(100, Math.round(r.secs / r.goal * 100)) : 0;
  const goal = !r.goal ? (r.between ? 'between moves' : 'between sets')
    : r.over ? `+${mmss(r.secs - r.goal)} over ${mmss(r.goal)}` : `${mmss(r.goal - r.secs)} to go of ${mmss(r.goal)}`;
  return `<div class="rest-box${r.over ? ' over' : ''}" id="restBox" role="timer" aria-label="Rested ${mmss(r.secs)}">
    <div class="rb-row"><span class="rb-label">${label}</span><b class="rb-time">${mmss(r.secs)}</b></div>
    ${r.goal ? `<div class="rb-bar"><i style="width:${pct}%"></i></div>` : ''}
    <span class="rb-goal">${goal}</span>
  </div>`;
}

// values being entered for the set on screen
let entry = null;      // { key, vals: [], kgs: [] }

export function mountSessionLog(view, params = []) {
  const id = params[0];
  const draw = () => {
    const x = sessionById(id);
    if (!x) { view.innerHTML = `<p class="empty">This workout log isn't here any more.</p>`; return; }
    if (x.end) { location.replace('#/workout/session/' + x.id); return; }
    const blocks = liveBlocks(x);
    const ci = blocks.findIndex((b) => !isDone(b));
    const cur = ci >= 0 ? blocks[ci] : null;
    const doneCount = blocks.filter(isDone).length;
    const changes = sessionChanges(x);
    const mins = Math.max(0, Math.round((Date.now() - x.ts) / 60000));
    if (cur) {
      const key = `${cur.id}:${cur.log.length}`;
      if (!entry || entry.key !== key) entry = { key, vals: cur.items.map(target), kgs: cur.items.map((it) => it.kg || 0) };
    }

    const folded = (b) => `
      <li class="lg-done${b.skipped ? ' skipped' : ''}">
        <span class="lg-tick">${b.skipped ? '–' : '✓'}</span>
        <span class="lg-names">${b.items.map((it) => `<b>${esc(it.name)}</b>${it.kg ? ` <em>${kgTxt(it.kg)}</em>` : ''}`).join(' + ')}</span>
        <span class="lg-vals">${b.skipped ? 'skipped' : b.items.map((_, i) => b.log.map((s) => s.items[i]?.v ?? '–').join(' · ')).join(' / ')}</span>
      </li>`;
    const setRow = (b, n) => {
      const s = b.log[n];
      const now = !s && n === b.log.length;
      const lead = s ? '<span class="sr-lead done">✓</span>' : `<span class="sr-lead${now ? ' now' : ''}">${n + 1}</span>`;
      const vals = b.items.map((it, i) => {
        if (now) return `<span class="lstep" data-i="${i}"><button data-step="-1" aria-label="Less ${esc(it.name)}">−</button><b id="val${i}">${entry.vals[i]}${unit(it)}</b><button data-step="1" aria-label="More ${esc(it.name)}">+</button></span>`;
        if (s) { const v = s.items[i]; const short = v && v.v < target(it); return `<span class="sr-v${short ? ' short' : ''}">${v ? v.v + unit(it) : '–'}${v && v.kg ? ` <em>${kgTxt(v.kg)}</em>` : ''}</span>`; }
        return `<span class="sr-v next">${target(it)}${unit(it)}</span>`;
      }).join('<span class="sr-plus">+</span>');
      return `<div class="lset${now ? ' now' : ''}${s ? ' done' : ''}">${lead}${now ? '' : `<span class="sr-label">Set ${n + 1}</span>`}<div class="sr-vals">${vals}</div></div>`;
    };
    const current = (b) => `
      <li class="lg-cur${b.items.length > 1 ? ' superset' : ''}" id="curBlock">
        ${b.items.length > 1 ? `<span class="ss-tag">SUPERSET · ${b.sets} SETS · REST ${b.rest} S AFTER</span>` : ''}
        <div class="lg-items">${b.items.map((it, i) => `
          <div class="lg-item">${it.types.map(tdot).join('')}<b>${esc(it.name)}</b>
            <span>${targetText(it, it)}${it.tempo ? ' · tempo ' + esc(it.tempo) : ''}</span>
            <button class="kg-chip${entry.kgs[i] ? ' on' : ''}" data-kg="${i}" aria-label="Weight for ${esc(it.name)}">${entry.kgs[i] ? kgTxt(entry.kgs[i]) + ' ✎' : '+ weight'}</button>
          </div>`).join('')}</div>
        ${[...Array(b.sets)].map((_, n) => setRow(b, n)).join('')}
        ${restBox(x)}
        <button class="btn primary wk" id="doneSet">Done set ${b.log.length + 1} of ${b.sets}</button>
        <div class="lg-tools">
          <button id="lessSet" ${b.sets <= Math.max(1, b.log.length + 1) ? 'disabled' : ''}>− set</button>
          <button id="moreSet">+ set</button>
          <button id="skipBlock">Skip move</button>
        </div>
        <p class="hint center">Rest ${b.rest} s between sets${b.after ? ` · ${b.after} s after this move` : ''}</p>
      </li>`;
    const pending = (b, i, first, last) => `
      <li class="lg-next" data-bid="${b.id}">
        <span class="lg-order"><button data-mv="up" aria-label="Move up" ${first ? 'disabled' : ''}>${icons.up}</button><button data-mv="down" aria-label="Move down" ${last ? 'disabled' : ''}>${icons.down}</button></span>
        <span class="lg-names">${b.items.map((it) => `<b>${esc(it.name)}</b>`).join(' + ')}<small>${b.sets} × ${b.items.map((it) => target(it) + unit(it)).join(' + ')}${b.items.some((it) => it.kg) ? ' · ' + b.items.map((it) => kgTxt(it.kg) || 'bw').join(' + ') : ''}</small></span>
        <button class="mini-x" data-rm="${b.id}" aria-label="Remove ${esc(b.items[0].name)}">×</button>
      </li>`;
    const later = blocks.filter((b, i) => i > ci && ci >= 0);

    view.innerHTML = `
      <header class="subhead">
        <button class="icon-btn ghost" id="backBtn" aria-label="Back">${icons.back}</button>
        <div class="sh-title"><h1>${esc(x.name)}</h1><span>${cur ? `Move ${ci + 1} of ${blocks.length}` : 'All done'} · ${mins} min · started ${hhmm(x.ts)}</span></div>
        ${cur ? `<button class="pill small" id="editBlock">✎ Edit</button>` : ''}
      </header>
      <div class="lg-progress"><i style="width:${blocks.length ? Math.round(doneCount / blocks.length * 100) : 0}%;background:var(--wk)"></i></div>
      ${changes.length ? `<div class="lg-changes" id="changeNote"><span>${changes.length} change${changes.length === 1 ? '' : 's'} so far</span><span>you choose what to keep at the end</span></div>` : ''}
      <ul class="lg-list" id="lgList">
        ${blocks.filter(isDone).map(folded).join('')}
        ${cur ? current(cur) : ''}
        ${later.map((b, i) => pending(b, i, i === 0, i === later.length - 1)).join('')}
      </ul>
      <div class="lg-bottom">
        <button class="dash-btn" id="addLive">+ Add a move</button>
        <button class="btn ${cur ? '' : 'primary wk'}" id="finish">${cur ? 'Finish early' : 'Finish workout'}</button>
      </div>`;

    $('backBtn').onclick = () => goBack('/workout');
    if (cur) {
      $('curBlock').onclick = (ev) => {
        const st = ev.target.closest('[data-step]');
        if (st) {
          const i = Number(st.closest('[data-i]').dataset.i), it = cur.items[i];
          const step = (it.mode === 'time' ? 5 : 1) * Number(st.dataset.step);
          entry.vals[i] = Math.max(0, entry.vals[i] + step);
          $('val' + i).textContent = entry.vals[i] + unit(it);
          return;
        }
        const kg = ev.target.closest('[data-kg]');
        if (kg) openWeightSheet(x, cur, Number(kg.dataset.kg));
      };
      $('doneSet').onclick = async () => {
        cur.log.push({ at: Date.now(), items: cur.items.map((it, i) => ({ v: entry.vals[i], kg: entry.kgs[i] })) });
        entry = null;
        await saveSession(x);
        if (isDone(cur)) {
          const nx = liveBlocks(x).find((b) => !isDone(b));
          showToast(nx ? `Rest ${cur.after} s · next: ${nx.items.map((it) => it.name).join(' + ')}` : 'Last set done — finish when you are ready');
        }
      };
      $('moreSet').onclick = () => { cur.sets += 1; saveSession(x); };
      $('lessSet').onclick = () => { if (cur.sets > Math.max(1, cur.log.length + 1)) { cur.sets -= 1; saveSession(x); } };
      $('skipBlock').onclick = () => {
        if (cur.log.length) cur.sets = cur.log.length; else cur.skipped = true;
        entry = null; saveSession(x);
      };
      $('editBlock').onclick = () => openBlockSheet(x, cur);
    }
    $('lgList').onclick = (ev) => {
      if (ev.target.closest('#curBlock')) return;
      const mv = ev.target.closest('[data-mv]');
      if (mv) {
        const bid = mv.closest('[data-bid]').dataset.bid;
        const all = x.blocks, i = all.findIndex((b) => b.id === bid);
        const dir = mv.dataset.mv === 'up' ? -1 : 1;
        let j = i + dir;
        while (all[j] && all[j].removed) j += dir;
        if (all[j] && !isDone(all[j]) && all[j] !== cur) { [all[i], all[j]] = [all[j], all[i]]; saveSession(x); }
        return;
      }
      const rm = ev.target.closest('[data-rm]');
      if (rm) {
        const b = x.blocks.find((y) => y.id === rm.dataset.rm);
        b.removed = true; saveSession(x);
        showToast(`Removed ${b.items.map((it) => it.name).join(' + ')}`, { undo: () => { b.removed = false; saveSession(x); } });
      }
    };
    $('addLive').onclick = () => openMovePicker({
      type: x.type, onPick: (ids, asOne) => {
        const mk = (mid) => { const m = moveById(mid); return { ...itemFor(m), name: m.name, types: m.types, mode: m.mode, side: m.side }; };
        const items = ids.map(mk);
        const add = (its) => x.blocks.push({ ...newBlock(its), log: [], skipped: false });
        if (asOne) add(items); else items.forEach((it) => add([it]));
        saveSession(x);
      }
    });
    $('finish').onclick = async () => {
      if (cur && !liveBlocks(x).some((b) => b.log.length)) {
        if (!window.confirm('Nothing logged yet. Cancel this workout?')) return;
        await deleteSession(x.id);
        entry = null;
        location.replace('#/workout');
        return;
      }
      x.end = Date.now();
      x.changes = sessionChanges(x);
      x.decided = !x.changes.length;
      entry = null;
      await saveSession(x);
      location.replace('#/workout/session/' + x.id);
    };
  };
  draw();
  const tick = setInterval(() => { const s = document.querySelector('.subhead .sh-title span'); if (s && !document.querySelector('.sheet')) draw(); }, 60000);
  // the rest box counts every second; only the box itself is redrawn
  const restTick = setInterval(() => {
    const box = $('restBox'), x = sessionById(id);
    if (box && x) box.outerHTML = restBox(x) || '<span id="restBox"></span>';
  }, 1000);
  return { update: draw, destroy() { clearInterval(tick); clearInterval(restTick); } };
}

// Change a weight for the rest of this move's sets
function openWeightSheet(x, b, i) {
  const it = b.items[i];
  let kg = entry.kgs[i] || 0;
  openSheet(`
    <div class="sheet-head"><h2>Weight · ${esc(it.name)}</h2><button class="icon-btn" data-close aria-label="Close">${icons.close}</button></div>
    <div class="stepper big"><button id="kgMinus" aria-label="Less weight">−2.5</button><div class="mid"><label for="kgIn">Extra weight</label><div class="val"><input id="kgIn" type="number" inputmode="decimal" min="0" step="0.5" value="${kg}"><span class="unit">kg</span></div></div><button id="kgPlus" aria-label="More weight">+2.5</button></div>
    <p class="hint">0 means bodyweight. Applies to this set and the ones after it.</p>
    <button class="btn primary wk" id="kgSave">Use this weight</button>`, {
    label: 'Weight',
    onMount: () => {
      const read = () => Math.max(0, Math.round((Number($('kgIn').value) || 0) * 2) / 2);
      $('kgMinus').onclick = () => { $('kgIn').value = Math.max(0, read() - 2.5); };
      $('kgPlus').onclick = () => { $('kgIn').value = read() + 2.5; };
      $('kgSave').onclick = () => {
        kg = read();
        entry.kgs[i] = kg;
        it.kg = kg;               // the plan for the rest of this move
        closeSheet();
        saveSession(x);
      };
    }
  });
}

// ✎ Edit: sets, rests and targets of the move on screen
function openBlockSheet(x, b) {
  openSheet(`
    <div class="sheet-head"><h2>Edit · ${esc(b.items.map((it) => it.name).join(' + '))}</h2><button class="icon-btn" data-close aria-label="Close">${icons.close}</button></div>
    ${b.items.map((it, i) => `
      <div class="eb-item"><b>${esc(it.name)}</b>
        <div class="we-fields">
          <label class="fbox"><span>${it.mode === 'time' ? 'Time (s)' : 'Reps'}</span><input type="number" inputmode="numeric" min="1" id="ebT${i}" value="${target(it)}"></label>
          <label class="fbox"><span>Tempo</span><input type="text" maxlength="8" id="ebTempo${i}" value="${esc(it.tempo || '')}" placeholder="—"></label>
          <label class="fbox"><span>Weight kg</span><input type="number" inputmode="decimal" min="0" step="0.5" id="ebKg${i}" value="${it.kg || ''}" placeholder="—"></label>
        </div></div>`).join('')}
    <div class="we-fields">
      <label class="fbox"><span>Sets</span><input type="number" inputmode="numeric" min="${Math.max(1, b.log.length)}" max="20" id="ebSets" value="${b.sets}"></label>
      <label class="fbox"><span>Rest · sets</span><input type="number" inputmode="numeric" min="0" step="5" id="ebRest" value="${b.rest}"></label>
      <label class="fbox"><span>Rest after</span><input type="number" inputmode="numeric" min="0" step="5" id="ebAfter" value="${b.after}"></label>
    </div>
    <button class="btn primary wk" id="ebSave">Save changes</button>`, {
    label: 'Edit move',
    onMount: () => {
      $('ebSave').onclick = () => {
        b.items.forEach((it, i) => {
          const v = Math.max(1, Math.round(Number($('ebT' + i).value) || 1));
          if (it.mode === 'time') it.secs = v; else it.reps = v;
          it.tempo = $('ebTempo' + i).value.trim();
          it.kg = Math.max(0, Math.round((Number($('ebKg' + i).value) || 0) * 2) / 2);
        });
        b.sets = Math.max(Math.max(1, b.log.length), Math.min(20, Math.round(Number($('ebSets').value) || 1)));
        b.rest = Math.max(0, Math.round(Number($('ebRest').value) || 0));
        b.after = Math.max(0, Math.round(Number($('ebAfter').value) || 0));
        entry = null;
        closeSheet();
        saveSession(x);
      };
    }
  });
}

// =========================================================
// Done / a past workout
// =========================================================
export function mountSessionDone(view, params = []) {
  const id = params[0];
  let draft = null;              // while editing: a copy of each block's set log
  const draw = () => {
    const x = sessionById(id);
    if (!x) { view.innerHTML = `<header class="subhead"><button class="icon-btn ghost" id="backBtn" aria-label="Back">${icons.back}</button><div class="sh-title"><h1>Workout</h1></div></header><p class="empty">This workout log isn't here any more.</p>`; $('backBtn').onclick = () => goBack('/workout'); return; }
    if (!x.end) { location.replace('#/workout/do/' + x.id); return; }
    const st = sessionStats(x);
    const day = new Date(x.ts).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
    const logged = x.blocks.filter((b) => !b.removed && b.log.length);
    // Edit: every set's reps (or seconds) and weight can be fixed
    const editRows = () => logged.map((b) => b.items.map((it, i) => `
      <li class="er-item"><span class="dr-name">${esc(it.name)}</span>
        ${draft[b.id].map((sl, n) => `<div class="er-set"><span>Set ${n + 1}</span>
          <label class="fbox"><span>${it.mode === 'time' ? 'Seconds' : 'Reps'}</span><input type="number" inputmode="numeric" min="0" data-b="${b.id}" data-n="${n}" data-i="${i}" data-k="v" value="${sl.items[i]?.v ?? 0}" aria-label="${esc(it.name)} set ${n + 1} ${it.mode === 'time' ? 'seconds' : 'reps'}"></label>
          <label class="fbox"><span>Weight kg</span><input type="number" inputmode="decimal" min="0" step="0.5" data-b="${b.id}" data-n="${n}" data-i="${i}" data-k="kg" value="${sl.items[i]?.kg || ''}" placeholder="—" aria-label="${esc(it.name)} set ${n + 1} weight"></label></div>`).join('')}
      </li>`).join('')).join('');
    const rows = draft ? editRows() : logged.flatMap((b) => b.items.map((it, i) => {
      const kgs = [...new Set(b.log.map((s) => s.items[i]?.kg || 0))].filter(Boolean);
      const vals = b.log.map((s) => s.items[i]?.v ?? '–');
      const short = b.log.some((s) => (s.items[i]?.v ?? 0) < target(it));
      return `<li><span class="dr-name">${esc(it.name)}${kgs.length ? ` · <em>${kgs.map((k) => '+' + k + ' kg').join(', ')}</em>` : ''}</span><span class="dr-vals">${vals.join(' · ')}${unit(it)} <i class="${short ? 'short' : 'ok'}">${short ? `of ${target(it)}` : '✓'}</i></span></li>`;
    })).join('');
    const pend = x.changes && x.changes.length && !x.decided;
    const current = state.workouts.filter((w) => w.current && w.id !== x.workoutId);
    view.innerHTML = `
      <header class="subhead">
        <button class="icon-btn ghost" id="backBtn" aria-label="Back">${icons.back}</button>
        <div class="sh-title"><h1>${esc(x.name)}</h1><span>${day} · ${hhmm(x.ts)} – ${hhmm(x.end)}</span></div>
      </header>
      <div class="done-hero"><span class="done-check" style="background:${tdotColor(x.type)}">✓</span><b>${draft ? 'Editing' : 'Workout done'}</b>
        <span class="dh-btns">${draft
          ? `<button class="pill small" id="cancelEdit">Cancel</button><button class="pill small save" id="saveEdit">Save</button>`
          : `<button class="pill small" id="editLog">✎ Edit</button><button class="pill small danger" id="delSession">Delete</button>`}</span></div>
      <div class="wbrief big"><span><b>${st.moves}</b>moves</span><span><b>${st.sets}</b>sets</span><span><b>${st.min}</b>min</span></div>
      <ul class="done-rows" id="doneRows">${rows || '<li class="empty small">No sets logged.</li>'}</ul>
      ${pend ? `
      <section class="changes-card" id="changesCard">
        <b>${x.changes.length} change${x.changes.length === 1 ? '' : 's'} to ${esc(x.name)}</b>
        <ul>${x.changes.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>
        <div class="btn-row"><button class="btn amber" id="applyChanges"${workoutById(x.workoutId) ? '' : ' disabled'}>Update the workout</button><button class="btn" id="keepChanges">Only this time</button></div>
        <small>Either way, this log keeps exactly what you did.</small>
      </section>` : ''}
      <label class="fl note-fl">Note<textarea id="sessNote" class="text-in grow" rows="3" maxlength="2000" placeholder="Felt strong, left wrist a bit sore…">${esc(x.note || '')}</textarea></label>
      ${current.length && !draft ? `<section class="wk-current"><div class="wk-sec-head"><b>Keep going?</b><span>or go for your run</span></div><ul class="wlist" id="keepList">${current.map((w) => workoutCard(w, { menu: false })).join('')}</ul></section>` : ''}
      <div class="page-end"></div>`;
    $('backBtn').onclick = () => goBack('/workout');
    // the note grows with its text instead of scrolling in a small box
    const note = $('sessNote');
    const grow = () => { note.style.height = 'auto'; note.style.height = note.scrollHeight + 2 + 'px'; };
    grow();
    note.oninput = grow;
    note.onchange = () => { x.note = note.value; saveSession(x); };
    if (draft) {
      $('doneRows').oninput = (ev) => {
        const f = ev.target.closest('[data-k]'); if (!f) return;
        const sl = draft[f.dataset.b][Number(f.dataset.n)];
        const i = Number(f.dataset.i);
        sl.items[i] = sl.items[i] || { v: 0, kg: 0 };
        sl.items[i][f.dataset.k] = f.dataset.k === 'kg' ? Math.max(0, Math.round((Number(f.value) || 0) * 2) / 2) : Math.max(0, Math.round(Number(f.value) || 0));
      };
      $('cancelEdit').onclick = () => { draft = null; draw(); };
      $('saveEdit').onclick = async () => {
        logged.forEach((b) => { b.log = draft[b.id]; });
        draft = null;
        await saveSession(x);
        showToast('Saved your changes to this log');
      };
    } else {
      $('editLog').onclick = () => {
        draft = {};
        logged.forEach((b) => { draft[b.id] = JSON.parse(JSON.stringify(b.log)); });
        draw();
      };
      $('delSession').onclick = () => confirmDelete(x);
    }
    if ($('applyChanges')) $('applyChanges').onclick = async () => {
      await applySessionToWorkout(x);
      x.decided = true; await saveSession(x);
      showToast(`Updated ${x.name}`);
    };
    if ($('keepChanges')) $('keepChanges').onclick = async () => { x.decided = true; await saveSession(x); showToast('Kept for this time only'); };
    if ($('keepList')) $('keepList').onclick = (ev) => {
      const s = ev.target.closest('[data-start]'); if (s) { startWorkout(s.dataset.start); return; }
      const o = ev.target.closest('[data-open]'); if (o) location.hash = '#/workout/edit/' + o.dataset.open;
    };
  };
  draw();
  // don't redraw under your fingers while you type a note or fix a set
  return { update: () => { if (!draft && document.activeElement?.id !== 'sessNote') draw(); }, destroy() {} };
}

// "Are you sure?" before a log is deleted
function confirmDelete(x) {
  openSheet(`
    <div class="sheet-head"><h2>Delete this log?</h2><button class="icon-btn" data-close aria-label="Close">${icons.close}</button></div>
    <p class="hint">${esc(x.name)} · ${new Date(x.ts).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}. It goes to the Trash for 30 days, so you can still bring it back.</p>
    <div class="btn-row"><button class="btn" data-close id="keepLog">Keep it</button><button class="btn danger-fill" id="confirmDel">Delete log</button></div>`, {
    label: 'Delete this log?',
    onMount: () => {
      $('confirmDel').onclick = async () => {
        await deleteSession(x.id);
        closeThen(() => {
          location.replace('#/workout');
          showToast('Deleted the workout log', { undo: () => restoreItem(x.id) });
        });
      };
    }
  });
}
const tdotColor = (t) => ({ push: '#F2617A', pull: '#7C8CF8', legs: '#5BD18B', core: '#F5C344' }[t] || '#2EC4B6');
