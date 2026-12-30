# Phalanx

Personal workout log for one person. v0.3.1 is a phone web app: log sets on the device, keep a copy in IndexedDB, and sync versioned JSON files to a `Phalanx` folder on Google Drive. There is no server. `npm run build` checks that the static files parse. Versions follow v0.x until the first full release, which will be 1.0. See `CHANGELOG.md`.

## Run locally

ES modules do not load from `file://`. From this folder:

```bash
python3 -m http.server 8080
```

Open `http://127.0.0.1:8080`. The first load seeds two sample workouts so the log works with no network and no Google account. Sample workouts stay on the phone and are not uploaded.

```bash
npm test
```

That runs the Strong CSV round trip and the merge-by-id checks. Node 20 or newer is enough. There are no dependencies.

## Config

`config.js` holds the only values you change:

| Name | Purpose |
| --- | --- |
| `BASE_PATH` | Leave `''`. URLs are relative, so they follow the directory the page is served from. |
| `PAGES_URL` | `https://delpheum-phalanx.pages.dev/`. Not prefixed onto requests. |
| `GOOGLE_ORIGIN` | `https://delpheum-phalanx.pages.dev`. This is the OAuth JavaScript origin and the redirect origin. It has no path. |
| `GOOGLE_CLIENT_ID` | Public browser OAuth client id. Not a secret. |
| `PICKER_API_KEY` | Empty until a browser API key exists. v0.1 does not open the Google Picker. |
| `DRIVE_SCOPE` | `https://www.googleapis.com/auth/drive.file` only. Calendar is not requested. |

Sign-in loads `https://accounts.google.com/gsi/client`. That script has to come from Google. Nothing else is loaded from a CDN. Location suggestions call `https://geocoding-api.open-meteo.com` with the text you typed. The content security policy allows that host, the Google sign-in host, and the Drive API, and blocks everything else.

## Deploy to Cloudflare Pages

The public site is https://delpheum-phalanx.pages.dev/. The workflow uploads this directory to the Cloudflare Pages project `delpheum-phalanx` when both `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` are set as repository secrets. If either secret is missing, that job is skipped. `phalanx.pages.dev` is a different site, so this project is not named `phalanx`. The source has no tokens, no API secret, and no personal workout data. There is no license file; do not add one.

A pull request deploys a preview with `--branch` set to the head branch. A push to `main` deploys production with `--branch=main`. Production is https://delpheum-phalanx.pages.dev/. Each preview branch also has a stable alias, `https://<branch>.delpheum-phalanx.pages.dev`, with the branch lowercased and every other character turned into a hyphen. The per-deployment `https://<hash>.delpheum-phalanx.pages.dev` address changes on every upload.

Pages paths stay relative (`./css/app.css`, `./js/app.js`, `./privacy.html`, manifest `start_url` and `scope` of `./`). The service worker is `./sw.js` next to `index.html`, and its scope is that same directory (`/` on delpheum-phalanx.pages.dev and on a local server). `BASE_PATH` stays empty so those relative URLs are not prefixed again.

Google sign-in uses the token client. Set the OAuth client’s authorized JavaScript origin to `https://delpheum-phalanx.pages.dev`. A preview can sign in only after that branch’s alias origin is added too. Origins cannot include a path or a wildcard, and the hash host is not stable. The flow does not redirect; if the console still requires a redirect URI, use `https://delpheum-phalanx.pages.dev` as well. For local runs, add `http://127.0.0.1:8080` and `http://localhost:8080` next to that origin. The client id and the sign-in code are unchanged.

Open the live URL once while online so the service worker can store the app. After that it opens offline.

## GitHub Pages redirect

https://delpheum.github.io/phalanx/ is no longer the app. Pages source is already GitHub Actions (`build_type: workflow`). There is no `gh-pages` branch, and Pages does not publish `main` as a branch deploy. After tests pass, the workflow uploads `github-pages/` only: `index.html`, `404.html`, and a replacement `sw.js`. Those files send the browser to https://delpheum-phalanx.pages.dev/, keep the query and hash, and unregister the old Phalanx service worker so a cached shell cannot trap an old bookmark.

The app `index.html`, `sw.js`, and other root files stay on `main` because Cloudflare Pages still deploys that directory. Do not replace the root `index.html` with the redirect stub.

## Data files

Everything that syncs is versioned JSON (`version: 1`) with `format`, `timezone` (`America/New_York`), `updatedAt`, and `records`. Record ids are UUIDs. Before a write, Phalanx reads the Drive file’s `version` and merges by id when it changed since the last sync. Nested sets merge by id too. A newer `updatedAt` wins a single record; an equal timestamp keeps the phone copy. Aliases are unioned.

```
Phalanx/
  core/profile.json
  core/settings.json
  core/projects.json          (empty until a later release)
  core/bodyweight.json        dated bodyweight entries
  exercise/exercises.json
  exercise/programs.json
  exercise/plan.json
  exercise/templates.json
  exercise/sessions-YYYY-MM.json
  exercise/pain.json
  cardio/run-YYYY-MM.json
  cardio/bike-YYYY-MM.json
  nutrition/reserved.json     (kept for older installs)
  nutrition/log.json          dated food logs
  exports/                    weekly Strong CSV and backups
  errors/log.json
```

Sessions live in the monthly file. Each session has `startedAt`, `endedAt`, `notes`, and `sets`. Each set has `exerciseId`, `setNumber`, `weight`, `weightUnit`, `reps`, targets, and `completedAt`. Extra fields such as `checkIn`, `cycleWeek`, and `projectIds` are reserved and are never written into the Strong CSV. Weight is stored in the unit it was logged in. Dumbbell weight is the total of both dumbbells.

The active program is full body, in pounds, with no preset days or times. You set a schedule yourself. Targets are starting points, not a claim about anyone’s current lifts. Starting a workout picks a template, or an empty workout. The old full-body list is the Full Body template. Templates are records in `exercise/templates.json`, keyed by id, and each exercise is a catalog id.

## Strong CSV

Export stays on the older columns, in order:

`Date, Workout Name, Duration, Exercise Name, Set Order, Weight, Reps, Distance, Seconds, Notes, Workout Notes, RPE`

Import reads that layout and the header Strong writes now:

`Date, Timezone, Workout, Workout Duration (s), Group, Exercise, Set, Weight (lb), Reps, RPE, Distance (ft), Duration (s), Rest Timer (s), Workout Notes, Exercise Notes`

The unit in parentheses can also be kilograms, or meters, kilometers, or miles. Durations in that file are seconds. The offset inside the Timezone value (`America/New_York (-05:00)` or with a `[device]` suffix) is the timestamp. Set `W` is a warm-up, `D` a drop set, `F` a failure set, and a number is a work set. Order is the file order within each exercise. `Group` is a superset label. `Rest Timer (s)` is stored on the set. Rest-timer *rows* in the older metric layout are still skipped.

Import also accepts semicolon-separated files, a `sep=` line, and decimal commas. A plain `Weight` column is pounds unless Settings is set to metric, or the header names the unit.

Strong’s own help center says a CSV export cannot be imported back into Strong (article “Can I export my workout data?”, last updated April 27, 2021). The weekly file is still the older column layout, so a backup round-trips. Re-importing the same file updates the earlier import instead of copying it. Each Strong name is matched to the catalog by exact text, then by case, punctuation, equipment in parentheses, synonyms, and word order, then by a confidence score. A high-confidence match is saved as an alias. A name with no reasonable match becomes a custom exercise, using the Strong name and its equipment. Only a genuinely ambiguous name stops on the pairing screen, with the best guess filled in. The auto-paired list can be changed there or later in Settings. A private export was used to check the current header and the matcher, and is not in this repository.

## v0.1 checklist

| Item | State |
| --- | --- |
| Strong-style workout screen: exercises, weight, reps, check | Done. Checked in desktop Chrome: start a workout, previous column, check a set, 2:30 rest clock, pain flag and a swap. Not tried on the Flip. |
| Targets as placeholder text; empty check logs the target | Done. Unit test, and a checked empty row saved 95 lb × 5. |
| Previous column, last session by default, best set in Settings | Done. Sample history showed 95×5. Best-set mode is covered by a unit test. |
| Full body program, pounds, no preset schedule | Done. Targets are starter numbers. |
| Each checked set saves on the phone and queues for Drive | Done on the phone copy. A checked set was in IndexedDB and the month file was in the upload queue. The Drive upload itself needs a real Google sign-in. |
| IndexedDB copy loads the screen without waiting on Drive | Done. Sample data is seeded on first open. With the network forced off, the cached app still opened. |
| Versioned JSON in a Phalanx folder; monthly session files; nutrition folder reserved | Done in the sync client. Creating the real Drive folder is untested without sign-in. |
| Check for change, then merge by id, before a write | Done. Merge logic is unit-tested. The Drive check uses the file `version`, not an etag. |
| UUIDs on records | Done. The built-in catalog uses stable UUID v5 ids. Logged sets use `crypto.randomUUID`. |
| Installable: manifest, service worker, offline cache | Done in code. Install on the Galaxy is untested. |
| Start-workout shortcut | Done in the manifest (`./#/workout`) and `?start=1`. Untested on the launcher. |
| Screen wake lock during a workout | Done when the setting is on (default on). Untested on the device. |
| Number pad for weight and reps | Done (`inputmode`). |
| Dark mode matching the phone, plus bigger text | Done. Default is match the phone and bigger text. |
| Clock-based rest timer, 2:30 main / 1:30 accessory, vibrate and notify | Done in code. Android delivery with the screen off is best-effort; the time comes from the clock, not a tick count. Untested on the device. |
| Plate calculator | Not in v0.1. It is a later release. Equipment (45 lb bar, plates, 5 lb jump) is stored. |
| Strong CSV import and export, aliases, automatic pairing | Done. Every built-in Strong name is an alias in `data/aliases.json`. Machine and cable stay separate. Export still writes the older columns. |
| Automatic weekly Strong CSV in `exports/` | Done in the sync path. Untested without Drive. |
| Pain flag: skip the lift, offer a swap, no diagnosis | Done. |
| Settings listed for v0.1 | Done. The bigger-text switch survived a reload in Chrome. Other fields use the same save path. Drive sync of settings needs sign-in. |
| Privacy policy, linked from Settings and sign-in, dated | Done. Last updated December 9, 2026. |
| Achilles reading these files instead of Strong | Not done here. The JSON layout above is what a check-in can read. Switching Achilles is outside this repo. |
| Google sign-in and Drive sync | Implemented, not verified with a real account from this environment. |
| Picker API | Config value only. Empty. App runs without it. |

A release is really done when the items above are tried on the phone: log a workout offline, confirm it syncs, import a Strong CSV, and change a setting.

## Roadmap

Versions follow v0.x until the first full release, which will be 1.0. This preview is v0.3.1.

| Milestone | Was | What it covers |
| --- | --- | --- |
| v0.1 | v1.0 | Reliable logging. |
| v0.2 | v1.1 | Bodyweight volume, weekly plan, Run and Bike logging. |
| v0.3 | v1.2 | Zero-thought navigation: Today, Train, Fuel, and Progress. v0.3.1 moves the live host to Cloudflare Pages. |
| v0.4 | v1.3 | Everyday fit. |
| v0.5 | v1.4 | Flip extras. |
| v0.6 | v2.0 | Nutrition extras. Food logs already live in `nutrition/log.json`. |
| v0.7 | v2.1 | Android wrapper and widget. |
| v0.8 | v3 | Sensors. |
| 1.0 | | First full release. Not used for these early builds. |

Not in v0.1: editable programs, check-in, cardio and weather calls, projects, charts, profile tab, plate calculator, calendar skip, cover-screen and flex layouts, and nutrition. The core files and empty project, body-weight, and nutrition slots are there so those can be added without a new storage scheme.
