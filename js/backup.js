// =========================================================
// Backup: save everything to a file on the phone, and load it back.
// =========================================================
import * as db from './db.js';

export const BACKUP_KIND = 'training-backup';

export async function saveBackup({ useShare = false } = {}) {
  const data = await db.exportAll();
  const file = { kind: BACKUP_KIND, version: 1, savedAt: new Date().toISOString(), ...data };
  const blob = new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' });
  const d = new Date();
  const name = `training-backup-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.json`;
  // Update 7: on the phone, offer the share sheet so it can go straight to Google Drive or Files.
  if (useShare) {
    const f = new File([blob], name, { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [f] })) {
      try { await navigator.share({ files: [f], title: 'Training backup' }); await db.setSetting('lastBackup', Date.now()); return name; }
      catch (e) { if (e && e.name === 'AbortError') return null; }          // closed the share sheet: not saved
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  await db.setSetting('lastBackup', Date.now());
  return name;
}

// Checks the file, then replaces all data with it. Throws a plain message if it isn't a backup.
// A Tracker backup from before the split (Update 10 or older) works too: its runs and
// workouts are taken, the rest is left to the Tracker.
export async function loadBackup(file) {
  let data;
  try { data = JSON.parse(await file.text()); } catch (e) { throw new Error("That file isn't a Training backup."); }
  if (!data || (data.kind !== BACKUP_KIND && data.kind !== 'tracker-backup')) throw new Error("That file isn't a Training backup.");
  const keep = ['runGoal', 'runBonus', 'runGoalLog', 'rideGoal', 'rideBonus', 'rideGoalLog', 'theme', 'startPage', 'lastBackup', 'backupSnooze'];
  const settings = {};
  Object.entries(data.settings || {}).forEach(([k, v]) => { if (keep.includes(k)) settings[k] = v; });
  if (!['workout', 'running', 'cycling'].includes(settings.startPage)) delete settings.startPage;
  settings.movedFromTracker = true;
  const clean = {
    runs: (data.runs || []).filter((r) => r && typeof r.id === 'string' && Number.isFinite(r.ts) && Number.isFinite(r.km))
      .map((r) => ({ id: r.id, ts: r.ts, km: r.km, sec: Number(r.sec) || 0, where: r.where === 'treadmill' ? 'treadmill' : 'outdoor', incline: Number(r.incline) || 0, note: String(r.note || '') })),
    rides: (data.rides || []).filter((r) => r && typeof r.id === 'string' && Number.isFinite(r.ts) && Number.isFinite(r.km))
      .map((r) => ({ id: r.id, ts: r.ts, km: r.km, sec: Number(r.sec) || 0, where: r.where === 'outdoor' ? 'outdoor' : 'indoor', note: String(r.note || '') })),
    moves: (data.moves || []).filter((m) => m && typeof m.id === 'string' && typeof m.name === 'string'),
    workouts: (data.workouts || []).filter((w) => w && typeof w.id === 'string' && Array.isArray(w.blocks)),
    sessions: (data.sessions || []).filter((x) => x && typeof x.id === 'string' && Number.isFinite(x.ts) && Array.isArray(x.blocks)),
    trash: (data.trash || []).filter((t) => t && typeof t.id === 'string' && Number.isFinite(t.ts) && ['run', 'ride', 'move', 'workout', 'session'].includes(t.kind)),
    settings
  };
  await db.importAll(clean);
  const logs = clean.sessions.length;
  return `${clean.runs.length} run${clean.runs.length === 1 ? '' : 's'}, ${clean.rides.length} ride${clean.rides.length === 1 ? '' : 's'}, ${logs} workout log${logs === 1 ? '' : 's'}`;
}
