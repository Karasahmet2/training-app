# Training

Workouts and runs, on the phone. Plain HTML, CSS and JavaScript: no build
step, nothing to install. Data stays on the phone (IndexedDB), with backups
to a file.

- Live: https://karasahmet2.github.io/training-app/
- Run it on the computer: open the folder in VS Code and start **Live Server**.
- Publish: VS Code **Commit**, then **Sync** (its own GitHub repo, `training-app`).

## Files

| | |
|---|---|
| `index.html` | the page and the bottom tabs |
| `css/style.css` | every style, and the themes |
| `js/app.js` | start-up and the page addresses |
| `js/state.js` | the data while the app runs |
| `js/db.js` | the database on the phone, and the one-time copy from the Tracker |
| `js/workout.js` | Workout page, Workouts, the workout editor, Moves |
| `js/wlog.js` | logging a workout, and a finished one |
| `js/wcal.js` | the workout calendar |
| `js/running.js`, `js/runcal.js` | Running: the weekly track, a run's page, the running calendar |
| `js/calshell.js`, `js/habits.js` | the calendar frame |
| `js/settings.js`, `js/backup.js`, `js/safety.js`, `js/themes.js`, `js/ui.js` | settings, backups, data safety, themes, small helpers |
| `js/config.js`, `sw.js` | the version number (keep both the same) and offline support |

## Updating

Raise the version in **both** `js/config.js` and `sw.js` (for example
`training-v1` → `training-v2`).

## training-v1 (Tracker Update 11)
- Workout and Running, moved out of the Tracker into their own app.
- The first time it opens, it copies your runs, moves, workouts and workout
  logs from the Tracker (same address, same phone). Nothing is deleted there.
  An old Tracker backup file can also be loaded here.
- **Notes on runs**: saving a run opens the run's own page — like a finished
  workout — with Edit and Delete at the top and a note that grows as you type.
  The note can also be written in the Log a run sheet, and shows in the
  running calendar.
- Long-press the app icon for shortcuts to Workout and Running.
