// =========================================================
// Saved data — the phone's built-in database (IndexedDB).
// Nothing here leaves the phone.
//
// Stores
//   runs     { id, ts, km, sec, where, incline, note }   one row per run
//   rides    { id, ts, km, sec, where, note }            one row per bike ride (v3)
//              where: 'indoor' | 'outdoor'
//              where: 'outdoor' | 'treadmill'; incline in % (treadmill only)
//   moves    { id, ts, name, types[], mode, side, reps, secs, tempo, kg, note, liked, archived }
//   workouts { id, ts, updated, name, type, current, previous, blocks[] }
//              block: { id, sets, rest, after, items: [{ moveId, reps|secs, tempo, kg }] }
//   sessions { id, ts, end, workoutId, name, type, blocks[], note, changes[], decided }
//              a copy of the workout as it was done, with every set's log
//   trash    { ...item, kind, deletedAt }  deleted items, kept 30 days
//              kind: 'run' | 'ride' | 'move' | 'workout' | 'session'
//   settings { key, value }
//
// The first time it opens, the app copies runs and workouts from the
// Tracker's database (see fromTracker below).
//
// Changing the layout? Bump DB_VERSION and add a step in migrate()
// so existing data carries over.
// =========================================================

const DB_NAME = 'training';
const DB_VERSION = 2;                 // 2: rides (training-v3)
export const TRASH_DAYS = 30;
const DATA = ['runs', 'rides', 'moves', 'workouts', 'sessions'];       // what this app saves and backs up
const STORE_OF = { run: 'runs', ride: 'rides', move: 'moves', workout: 'workouts', session: 'sessions' };

let dbPromise = null;

function migrate(db, oldVersion) {
  // Each case runs once, in order, for phones coming from an older version.
  switch (oldVersion) {
    case 0: {
      for (const n of ['runs', 'moves', 'workouts', 'sessions']) db.createObjectStore(n, { keyPath: 'id' }).createIndex('ts', 'ts');
      db.createObjectStore('trash', { keyPath: 'id' });
      db.createObjectStore('settings', { keyPath: 'key' });
    }
    // falls through
    case 1: {
      // training-v3: bike rides. Nothing else changes.
      db.createObjectStore('rides', { keyPath: 'id' }).createIndex('ts', 'ts');
    }
    // case 2: future migrations go here
  }
}

export function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (ev) => migrate(req.result, ev.oldVersion);
    req.onsuccess = () => {
      const db = req.result;
      // Update 7: if a newer version of the app opens (another tab, or the
      // installed app next to a Chrome tab), step aside so it can upgrade,
      // then reload into the new version. Nothing is lost.
      db.onversionchange = () => { db.close(); dbPromise = null; location.reload(); };
      resolve(db);
    };
    // An older copy is still holding the data; it will step aside on its own
    // (above). Very old copies don't know how, so tell the user what to do.
    req.onblocked = () => window.dispatchEvent(new CustomEvent('app:blocked'));
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

const done = (req) => new Promise((resolve, reject) => {
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});
const finished = (tx) => new Promise((resolve, reject) => {
  tx.oncomplete = () => resolve();
  tx.onerror = () => reject(tx.error);
  tx.onabort = () => reject(tx.error);
});

async function store(name, mode = 'readonly') {
  const db = await open();
  return db.transaction(name, mode).objectStore(name);
}

// Move any item to the Trash / back. STORE_OF (above) says which store each kind lives in.
export async function trashItem(kind, id) {
  const db = await open();
  const name = STORE_OF[kind];
  const tx = db.transaction([name, 'trash'], 'readwrite');
  const s = tx.objectStore(name);
  const item = await done(s.get(id));
  if (item) {
    s.delete(id);
    tx.objectStore('trash').put({ ...item, kind, deletedAt: Date.now() });
  }
  await finished(tx);
  return item || null;
}
export async function restoreItem(id) {
  const db = await open();
  const tx = db.transaction([...DATA, 'trash'], 'readwrite');
  const trash = tx.objectStore('trash');
  const t = await done(trash.get(id));
  if (t) {
    trash.delete(id);
    const { kind, deletedAt, ...item } = t;
    tx.objectStore(STORE_OF[kind] || DATA[0]).put(item);
  }
  await finished(tx);
  return t || null;
}

// ---------- any store ----------
export async function all(name) { return done((await store(name)).getAll()); }
export async function put(name, item) { return done((await store(name, 'readwrite')).put(item)); }
export async function remove(name, id) { return done((await store(name, 'readwrite')).delete(id)); }

// ---------- trash ----------
export async function trashList() {
  return (await done((await store('trash')).getAll())).filter((t) => STORE_OF[t.kind]);   // only this app's kinds
}
export async function purgeTrash(now = Date.now()) {
  const limit = now - TRASH_DAYS * 864e5;
  const db = await open();
  const tx = db.transaction('trash', 'readwrite');
  const s = tx.objectStore('trash');
  const items = await done(s.getAll());
  items.filter((t) => t.deletedAt < limit).forEach((t) => s.delete(t.id));
  await finished(tx);
}
export async function emptyTrash() {
  return done((await store('trash', 'readwrite')).clear());
}

// ---------- settings ----------
export async function getSettings() {
  const rows = await done((await store('settings')).getAll());
  const out = {};
  rows.forEach((r) => { out[r.key] = r.value; });
  return out;
}
export async function setSetting(key, value) {
  return done((await store('settings', 'readwrite')).put({ key, value }));
}

// Several settings in one go, so they can't half-save
export async function setSettings(obj) {
  const db = await open();
  const tx = db.transaction('settings', 'readwrite');
  Object.entries(obj).forEach(([key, value]) => tx.objectStore('settings').put({ key, value }));
  await finished(tx);
}

// ---------- backup ----------
export async function exportAll() {
  const out = { trash: await trashList(), settings: await getSettings() };
  for (const n of DATA) out[n] = await all(n);
  return out;
}

// Replaces everything with the backup's contents
export async function importAll(data) {
  const db = await open();
  const tx = db.transaction([...DATA, 'trash', 'settings'], 'readwrite');
  for (const n of [...DATA, 'trash']) { const s = tx.objectStore(n); s.clear(); (data[n] || []).forEach((x) => s.put(x)); }
  const settings = tx.objectStore('settings');
  settings.clear();
  Object.entries(data.settings || {}).forEach(([key, value]) => settings.put({ key, value }));
  await finished(tx);
}

// ---------- bring runs and workouts over from the Tracker (once) ----------
// Both apps live at the same address (karasahmet2.github.io), so the phone
// keeps their databases side by side. Copies, never moves: the Tracker's
// copy stays where it was. Returns how many items came over, or null.
export async function fromTracker() {
  if (!indexedDB.databases) return null;
  const list = await indexedDB.databases();
  if (!list.some((d) => d.name === 'tracker')) return null;
  const old = await new Promise((resolve) => {
    const req = indexedDB.open('tracker');
    req.onupgradeneeded = () => req.transaction.abort();      // never create an empty one
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
  if (!old) return null;
  const names = DATA.filter((n) => old.objectStoreNames.contains(n));
  const data = {};
  for (const n of names) data[n] = await done(old.transaction(n).objectStore(n).getAll());
  const settings = {};
  if (old.objectStoreNames.contains('settings')) {
    (await done(old.transaction('settings').objectStore('settings').getAll()))
      .filter((r) => ['runGoal', 'runBonus', 'runGoalLog', 'theme'].includes(r.key)).forEach((r) => { settings[r.key] = r.value; });
  }
  old.close();
  if (settings.runGoal && !settings.runGoalLog) settings.runGoalLog = [{ from: '0000-00-00', goal: settings.runGoal, bonus: settings.runBonus || 5 }];
  const db = await open();
  const tx = db.transaction([...DATA, 'settings'], 'readwrite');
  let count = 0;
  for (const n of names) data[n].forEach((x) => { tx.objectStore(n).put(x); count++; });
  Object.entries(settings).forEach(([key, value]) => tx.objectStore('settings').put({ key, value }));
  await finished(tx);
  return count;
}
