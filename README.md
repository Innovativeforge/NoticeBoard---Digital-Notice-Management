# NoticeBoard

A dependency-free digital notice board management system built with HTML5, CSS3 and vanilla JavaScript.
It includes an administrative dashboard, full notice CRUD, local analytics, and a separate public kiosk display.

## Deploy

Upload this folder to any static host (or open `index.html` directly). No build step, package manager, backend or API is required.

- `index.html` — app shell, navigation, icon symbols
- `style.css` — design system, light/dark themes, responsive and print styles
- `app.js` — shell, routing, UI primitives, editor, list, dialogs
- `storage.js` — LocalStorage metadata/preferences and IndexedDB attachments
- `notices.js` — model, validation, CRUD, filtering, status rules and metrics
- `dashboard.js` — dashboard and native SVG/CSS charts
- `display.js` — public kiosk view, clock and rotation
- `settings.js` — preferences, backup/restore and CSV export
- `sw.js` — optional offline app-shell cache
- `assets/` — favicon and notes

## Local data

Notice metadata, preferences and activity are stored in **LocalStorage** on the current device. Attachments are stored in **IndexedDB** (a small LocalStorage fallback is used where IndexedDB is unavailable). Data is never sent anywhere, is not synchronized between devices or browsers, and is **not automatically backed up**. Use **Settings → Export JSON backup** before clearing browser data or moving devices; **Restore from JSON** brings notices, preferences, activity and attachments back.

## Navigation

Routes use URL hashes, so the public display can be opened directly at `index.html#/display`. The public view intentionally has no administrative controls; press `Alt + Shift + D` or use the browser back button to return to the dashboard.

Keyboard shortcuts: `N` new notice, `/` focus search, `Esc` close dialog, `Alt + Shift + D` exit public display.

Sample notices are inserted on first visit only. They can be reloaded or removed from Settings.
