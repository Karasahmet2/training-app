// =========================================================
// The app's data while it runs, kept in step with the database.
// Pages read from `state` and call these functions to change it;
// every change tells the open page to redraw.
// =========================================================
import * as db from './db.js';
import { dayKey, uid } from './ui.js';

export const DEFAULTS = {
  theme: 'midnight',             // midnight | daylight | ocean | berry
  runGoal: 15,                   // km per week (Monday–Sunday)
  runBonus: 5,                   // km on the bonus lap
  runGoalLog: null,              // [{ from: 'YYYY-MM-DD' (a Monday), goal, bonus }]
  rideGoal: 60,                  // km per week on the bike (v3)
  rideBonus: 20,
  rideGoalLog: null,
  lastBackup: 0,                 // when a backup file was last saved
  backupSnooze: 0,               // "remind me later" until this time
  movedFromTracker: false        // runs and workouts were copied from the Tracker once
};

export const state = {
  settings: { ...DEFAULTS },
  runs: [],                      // { id, ts, km, sec, where, incline, note }
  rides: [],                     // { id, ts, km, sec, where, note }
  moves: [],                     // see db.js for the shapes
  workouts: [],
  sessions: []                   // oldest first
};

const listeners = new Set();
export const onChange = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const emit = () => listeners.forEach((fn) => fn());

export async function load() {
  await db.open();
  await db.purgeTrash();
  state.settings = { ...DEFAULTS, ...(await db.getSettings()) };
  state.runs = (await db.all('runs')).sort((a, b) => a.ts - b.ts);
  state.rides = (await db.all('rides')).sort((a, b) => a.ts - b.ts);
  state.moves = (await db.all('moves')).sort((a, b) => a.name.localeCompare(b.name));
  state.workouts = (await db.all('workouts')).sort((a, b) => a.ts - b.ts);
  state.sessions = (await db.all('sessions')).sort((a, b) => a.ts - b.ts);
  if (!Array.isArray(state.settings.runGoalLog) || !state.settings.runGoalLog.length) {
    state.settings.runGoalLog = [{ from: '0000-00-00', goal: state.settings.runGoal, bonus: state.settings.runBonus }];
    await db.setSetting('runGoalLog', state.settings.runGoalLog);
  }
  if (!Array.isArray(state.settings.rideGoalLog) || !state.settings.rideGoalLog.length) {
    state.settings.rideGoalLog = [{ from: '0000-00-00', goal: state.settings.rideGoal, bonus: state.settings.rideBonus }];
    await db.setSetting('rideGoalLog', state.settings.rideGoalLog);
  }
}

export async function setSetting(key, value) {
  state.settings[key] = value;
  await db.setSetting(key, value);
  emit();
}
export async function reloadAll() { await load(); emit(); }

// Restore anything from the Trash (a run, move, workout or workout log)
export async function restoreItem(id) {
  const t = await db.restoreItem(id);
  if (t) {
    const { kind, deletedAt, ...item } = t;
    if (kind === 'move') { state.moves.push(item); state.moves.sort((a, b) => a.name.localeCompare(b.name)); }
    else if (kind === 'workout') { state.workouts.push(item); state.workouts.sort((a, b) => a.ts - b.ts); }
    else if (kind === 'session') { state.sessions.push(item); state.sessions.sort((a, b) => a.ts - b.ts); }
    else if (kind === 'ride') { state.rides.push(item); state.rides.sort((a, b) => a.ts - b.ts); }
    else { state.runs.push(item); state.runs.sort((a, b) => a.ts - b.ts); }
  }
  emit();
  return t;
}

// =========================================================
// Running (Update 5). Goals are per week, Monday to Sunday.
// Like water, a new weekly goal counts from this week on.
// =========================================================
export const mondayKey = (ts = Date.now()) => {
  const d = new Date(ts); d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return dayKey(d.getTime());
};

// p = 'run' or 'ride': each keeps its own goal and goal history
function goalFor(p, weekKey) {
  const log = state.settings[p + 'GoalLog'] || [];
  let g = { goal: state.settings[p + 'Goal'], bonus: state.settings[p + 'Bonus'] };
  for (const e of log) { if (e.from <= weekKey) g = { goal: e.goal, bonus: e.bonus }; else break; }
  if (log.length && weekKey < log[0].from) g = { goal: log[0].goal, bonus: log[0].bonus };
  return g;
}
async function setGoal(p, { goal = state.settings[p + 'Goal'], bonus = state.settings[p + 'Bonus'] }) {
  const week = mondayKey();
  const log = (state.settings[p + 'GoalLog'] || []).filter((e) => e.from < week);
  log.push({ from: week, goal, bonus });
  const ch = { [p + 'Goal']: goal, [p + 'Bonus']: bonus, [p + 'GoalLog']: log };
  Object.assign(state.settings, ch);
  emit();
  await db.setSettings(ch);
}
export const runGoalFor = (weekKey = mondayKey()) => goalFor('run', weekKey);
export const setRunGoal = (g) => setGoal('run', g);

export function runsInWeek(weekKey = mondayKey()) {
  return state.runs.filter((r) => mondayKey(r.ts) === weekKey);
}
export function runsOn(key) {
  return state.runs.filter((r) => dayKey(r.ts) === key);
}

const cleanRun = (r) => ({
  id: r.id, ts: r.ts, km: Math.round(r.km * 100) / 100, sec: Math.round(r.sec),
  where: r.where === 'treadmill' ? 'treadmill' : 'outdoor',
  incline: r.where === 'treadmill' ? Math.round((Number(r.incline) || 0) * 10) / 10 : 0,
  note: String(r.note || '').slice(0, 2000)                 // Update 11: a note on the run
});
export const runById = (id) => state.runs.find((r) => r.id === id) || null;

export async function addRun(r) {
  const run = cleanRun({ ...r, id: uid() });
  state.runs.push(run);
  state.runs.sort((a, b) => a.ts - b.ts);
  await db.put('runs', run);
  emit();
  return run;
}
export async function updateRun(id, changes) {
  const i = state.runs.findIndex((x) => x.id === id);
  if (i < 0) return null;
  const before = { ...state.runs[i] };
  state.runs[i] = cleanRun({ ...state.runs[i], ...changes });
  state.runs.sort((a, b) => a.ts - b.ts);
  await db.put('runs', state.runs.find((x) => x.id === id));
  emit();
  return before;
}
export async function deleteRun(id) {
  const r = await db.trashItem('run', id);
  state.runs = state.runs.filter((x) => x.id !== id);
  emit();
  return r;
}
export async function undoAddRun(id) {
  await db.remove('runs', id);
  state.runs = state.runs.filter((x) => x.id !== id);
  emit();
}
// Restore anything from the Trash (drink or run)
// ---------- run maths ----------
export const paceSec = (r) => (r.km > 0 ? r.sec / r.km : 0);              // seconds per km
export const speedKmh = (r) => (r.sec > 0 ? r.km / (r.sec / 3600) : 0);
export const climbedM = (r) => (r.where === 'treadmill' ? Math.round(r.km * 1000 * (r.incline || 0) / 100) : 0);

// =========================================================
// Cycling (training-v3): like running, with indoor / outdoor and
// its own weekly goal.
// =========================================================
export const rideGoalFor = (weekKey = mondayKey()) => goalFor('ride', weekKey);
export const setRideGoal = (g) => setGoal('ride', g);
export const ridesInWeek = (weekKey = mondayKey()) => state.rides.filter((r) => mondayKey(r.ts) === weekKey);
export const ridesOn = (key) => state.rides.filter((r) => dayKey(r.ts) === key);
export const rideById = (id) => state.rides.find((r) => r.id === id) || null;
const cleanRide = (r) => ({
  id: r.id, ts: r.ts, km: Math.round(r.km * 100) / 100, sec: Math.round(r.sec),
  where: r.where === 'outdoor' ? 'outdoor' : 'indoor',
  note: String(r.note || '').slice(0, 2000)
});
export async function addRide(r) {
  const ride = cleanRide({ ...r, id: uid() });
  state.rides.push(ride);
  state.rides.sort((a, b) => a.ts - b.ts);
  await db.put('rides', ride);
  emit();
  return ride;
}
export async function updateRide(id, changes) {
  const i = state.rides.findIndex((x) => x.id === id);
  if (i < 0) return null;
  const before = { ...state.rides[i] };
  state.rides[i] = cleanRide({ ...state.rides[i], ...changes });
  state.rides.sort((a, b) => a.ts - b.ts);
  await db.put('rides', state.rides.find((x) => x.id === id));
  emit();
  return before;
}
export async function deleteRide(id) {
  const r = await db.trashItem('ride', id);
  state.rides = state.rides.filter((x) => x.id !== id);
  emit();
  return r;
}

// =========================================================
// Update 10: workouts — moves, workouts and logged sessions
// =========================================================
export const WTYPES = {
  push: { name: 'Push', color: '#F2617A' },
  pull: { name: 'Pull', color: '#7C8CF8' },
  legs: { name: 'Legs', color: '#5BD18B' },
  core: { name: 'Core', color: '#F5C344' }
};
export const WTYPE_IDS = Object.keys(WTYPES);
const clone = (x) => JSON.parse(JSON.stringify(x));
export const moveById = (id) => state.moves.find((m) => m.id === id) || null;
export const workoutById = (id) => state.workouts.find((w) => w.id === id) || null;
export const sessionById = (id) => state.sessions.find((x) => x.id === id) || null;

// ---------- moves ----------
export function cleanMove(m) {
  const types = (Array.isArray(m.types) ? m.types : []).filter((t) => WTYPES[t]);
  return {
    id: m.id || uid(), ts: m.ts || Date.now(),
    name: String(m.name || '').trim().slice(0, 40) || 'Move',
    types: types.length ? [...new Set(types)] : ['push'],
    mode: m.mode === 'time' ? 'time' : 'reps',
    side: !!m.side,
    reps: Math.max(1, Math.round(Number(m.reps) || 8)),
    secs: Math.max(5, Math.round(Number(m.secs) || 30)),
    tempo: String(m.tempo || '').trim().slice(0, 8),
    kg: Math.max(0, Math.round((Number(m.kg) || 0) * 2) / 2),
    note: String(m.note || '').slice(0, 300),
    liked: !!m.liked, archived: !!m.archived
  };
}
export async function saveMove(m) {
  const c = cleanMove(m);
  await db.put('moves', c);
  const i = state.moves.findIndex((x) => x.id === c.id);
  if (i >= 0) state.moves[i] = c; else state.moves.push(c);
  state.moves.sort((a, b) => a.name.localeCompare(b.name));
  emit();
  return c;
}
// how many saved workouts use a move
export const moveUses = (id) => state.workouts.filter((w) => w.blocks.some((b) => b.items.some((it) => it.moveId === id))).length;
export async function deleteMove(id) {
  if (moveUses(id)) return null;                 // used moves are archived, not deleted
  const m = await db.trashItem('move', id);
  state.moves = state.moves.filter((x) => x.id !== id);
  emit();
  return m;
}

// ---------- workouts ----------
export const newBlock = (items = []) => ({ id: uid(), sets: 3, rest: 120, after: 90, items });
// a workout item starts from the move's defaults
export function itemFor(move) {
  return { moveId: move.id, reps: move.reps, secs: move.secs, tempo: move.tempo, kg: move.kg };
}
export function cleanWorkout(w) {
  return {
    id: w.id || uid(), ts: w.ts || Date.now(), updated: Date.now(),
    name: String(w.name || '').trim().slice(0, 40) || 'Workout',
    type: WTYPES[w.type] ? w.type : 'push',
    current: !!w.current, previous: !!w.previous,
    blocks: (w.blocks || []).filter((b) => b.items && b.items.length).map((b) => ({
      id: b.id || uid(),
      sets: Math.max(1, Math.min(20, Math.round(Number(b.sets) || 1))),
      rest: Math.max(0, Math.round(Number(b.rest) || 0)),
      after: Math.max(0, Math.round(Number(b.after) || 0)),
      items: b.items.map((it) => ({
        moveId: it.moveId, reps: Math.max(1, Math.round(Number(it.reps) || 1)), secs: Math.max(1, Math.round(Number(it.secs) || 1)),
        tempo: String(it.tempo || '').slice(0, 8), kg: Math.max(0, Math.round((Number(it.kg) || 0) * 2) / 2)
      }))
    }))
  };
}
export async function saveWorkout(w) {
  const c = cleanWorkout(w);
  await db.put('workouts', c);
  const i = state.workouts.findIndex((x) => x.id === c.id);
  if (i >= 0) state.workouts[i] = c; else state.workouts.push(c);
  emit();
  return c;
}
export async function deleteWorkout(id) {
  const w = await db.trashItem('workout', id);
  state.workouts = state.workouts.filter((x) => x.id !== id);
  emit();
  return w;
}
// Duplicate is just a copy: no tags, nothing else changes
export async function duplicateWorkout(id) {
  const w = workoutById(id);
  if (!w) return null;
  const copy = clone(w);
  Object.assign(copy, { id: uid(), ts: Date.now(), name: (w.name + ' (copy)').slice(0, 40), current: false, previous: false });
  copy.blocks.forEach((b) => { b.id = uid(); });
  return saveWorkout(copy);
}

// Rough length: each rep takes its tempo (or 3 s), holds take their time, plus rests
const repSecs = (tempo) => { const d = String(tempo || '').replace(/\D/g, ''); const sum = d.length >= 3 ? [...d].reduce((a, c) => a + Number(c), 0) : 0; return sum || 3; };
export function itemSecs(it, move) {
  const n = move && move.side ? 2 : 1;
  return (move && move.mode === 'time' ? it.secs : it.reps * repSecs(it.tempo)) * n;
}
export function brief(blocks) {
  let sets = 0, secs = 0;
  const moves = new Set();
  blocks.forEach((b, i) => {
    sets += b.sets;
    b.items.forEach((it) => { moves.add(it.moveId); secs += b.sets * itemSecs(it, it.move || moveById(it.moveId)); });
    secs += b.rest * Math.max(0, b.sets - 1) + (i < blocks.length - 1 ? b.after : 0);
  });
  return { moves: moves.size, sets, min: secs ? Math.max(1, Math.round(secs / 60)) : 0 };
}

// ---------- sessions (a workout being done, or done) ----------
// The session keeps its own copy of every move, so later edits never change old logs.
function snapshotBlocks(blocks) {
  return clone(blocks).map((b) => ({
    ...b, log: [], skipped: false,
    items: b.items.map((it) => {
      const m = moveById(it.moveId) || {};
      return { ...it, name: m.name || 'Move', types: m.types || [], mode: m.mode || 'reps', side: !!m.side };
    })
  }));
}
export const activeSession = () => state.sessions.find((x) => !x.end) || null;

// Update 12: rest timer. Every ticked set keeps the moment it was ticked (`at`).
// The rest counts up from the last ticked set: between sets of a move, or,
// when a move is finished, until the first set of the next one.
// Returns null when there is nothing to time (no set yet, all done, or over an hour).
export function restNow(x) {
  const blocks = x.blocks.filter((b) => !b.removed);
  const isDone = (b) => b.skipped || b.log.length >= b.sets;
  const ci = blocks.findIndex((b) => !isDone(b));
  if (ci < 0) return null;
  const cur = blocks[ci];
  let last = null, goal = 0, between = false;
  if (cur.log.length) { last = cur.log[cur.log.length - 1]; goal = cur.rest; }
  else {
    const prev = blocks.slice(0, ci).reverse().find((b) => b.log.length);
    if (prev) { last = prev.log[prev.log.length - 1]; goal = prev.after; between = true; }
  }
  if (!last || !last.at) return null;
  const secs = Math.max(0, Math.floor((Date.now() - last.at) / 1000));
  if (secs >= 3600) return null;
  return { secs, goal, between, over: goal > 0 && secs >= goal };
}
export const mmss = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
export async function startSession(workoutId) {
  const w = workoutById(workoutId);
  if (!w) return null;
  const x = { id: uid(), ts: Date.now(), end: null, workoutId: w.id, name: w.name, type: w.type, blocks: snapshotBlocks(w.blocks), note: '', changes: [], decided: false };
  await db.put('sessions', x);
  state.sessions.push(x);
  emit();
  return x;
}
export async function saveSession(x) {
  await db.put('sessions', x);
  const i = state.sessions.findIndex((y) => y.id === x.id);
  if (i >= 0) state.sessions[i] = x; else { state.sessions.push(x); state.sessions.sort((a, b) => a.ts - b.ts); }
  emit();
  return x;
}
export async function deleteSession(id) {
  const x = await db.trashItem('session', id);
  state.sessions = state.sessions.filter((y) => y.id !== id);
  emit();
  return x;
}
// What changed against the saved workout (shown on the Done page)
export function sessionChanges(x) {
  const w = workoutById(x.workoutId);
  if (!w) return [];
  const out = [];
  const nameOf = (b) => b.items.map((it) => (it.name || moveById(it.moveId)?.name || 'Move')).join(' + ');
  const live = x.blocks.filter((b) => !b.removed);
  const orig = new Map(w.blocks.map((b) => [b.id, b]));
  live.forEach((b) => {
    const o = orig.get(b.id);
    if (!o) { out.push(`Added ${nameOf(b)}`); return; }
    if (o.sets !== b.sets) out.push(`${nameOf(b)}: sets ${o.sets} → ${b.sets}`);
    if (o.rest !== b.rest) out.push(`${nameOf(b)}: rest ${o.rest} → ${b.rest} s`);
    if (o.after !== b.after) out.push(`${nameOf(b)}: rest after ${o.after} → ${b.after} s`);
    b.items.forEach((it, j) => {
      const oi = o.items[j];
      if (!oi || oi.moveId !== it.moveId) return;
      const nm = it.name;
      if (it.mode === 'time' ? oi.secs !== it.secs : oi.reps !== it.reps) out.push(`${nm}: ${it.mode === 'time' ? `${oi.secs} → ${it.secs} s` : `reps ${oi.reps} → ${it.reps}`}`);
      if ((oi.kg || 0) !== (it.kg || 0)) out.push(`${nm}: weight ${oi.kg ? '+' + oi.kg + ' kg' : '—'} → ${it.kg ? '+' + it.kg + ' kg' : '—'}`);
      if ((oi.tempo || '') !== (it.tempo || '')) out.push(`${nm}: tempo ${oi.tempo || '—'} → ${it.tempo || '—'}`);
    });
  });
  w.blocks.forEach((o) => { if (!live.some((b) => b.id === o.id)) out.push(`Removed ${o.items.map((it) => moveById(it.moveId)?.name || 'Move').join(' + ')}`); });
  const before = w.blocks.map((b) => b.id).filter((id) => live.some((b) => b.id === id));
  const after = live.map((b) => b.id).filter((id) => orig.has(id));
  if (before.join() !== after.join()) out.push('Changed the order of moves');
  return out;
}
// Copy the session's plan back into the workout ("Update the workout")
export async function applySessionToWorkout(x) {
  const w = workoutById(x.workoutId);
  if (!w) return null;
  const blocks = x.blocks.filter((b) => !b.removed).map((b) => ({
    id: b.id, sets: b.sets, rest: b.rest, after: b.after,
    items: b.items.map((it) => ({ moveId: it.moveId, reps: it.reps, secs: it.secs, tempo: it.tempo, kg: it.kg }))
  }));
  return saveWorkout({ ...w, blocks });
}
export function sessionStats(x) {
  const done = x.blocks.filter((b) => b.log.length);
  const moves = new Set();
  done.forEach((b) => b.items.forEach((it) => moves.add(it.moveId)));
  const sets = done.reduce((n, b) => n + b.log.length, 0);
  const min = Math.max(1, Math.round(((x.end || Date.now()) - x.ts) / 60000));
  return { moves: moves.size, sets, min };
}
export const sessionsOn = (key) => state.sessions.filter((x) => x.end && dayKey(x.ts) === key);
export const lastDone = (workoutId) => { const l = state.sessions.filter((x) => x.end && x.workoutId === workoutId); return l.length ? l[l.length - 1] : null; };

