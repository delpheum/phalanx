# Changelog

App versions follow v0.x until the first full release, which will be 1.0. These numbers replace the labels used when the same builds shipped as v1.0.x. Git history and any existing tags are unchanged. Data-file `version: 1` is a storage format, not an app version.

## 0.3.1

Cloudflare Pages at https://delpheum-phalanx.pages.dev/ is the live host. GitHub Pages at https://delpheum.github.io/phalanx/ now publishes a redirect stub that keeps the query and hash, names the Cloudflare address as canonical, and unregisters the old service worker so a cached phone copy cannot keep serving the previous host. The app files on `main` are unchanged for the Cloudflare deploy. Sign in on the new host with the same Google account to load the Drive copy. Workouts that lived only in the old origin’s IndexedDB stay on that origin.

## 0.3.0

Preview. Today, Train, Fuel, and Progress sit on a persistent bottom bar, and Settings is a gear in the top right. Today starts the next workout or a 20-min Floor session, shows calorie and protein progress, and logs bodyweight in one place. Train keeps Lift, Run, Bike, Templates, and History in view. Active sets show last time, previous values as placeholders, and +2.5 / +5 load and +1 rep steppers. Fuel logs food against daily targets. Progress groups lifting PRs, bodyweight, and cardio benchmarks. An in-progress workout stays reachable from a banner on every tab. Existing workout, bodyweight, Drive, and sign-in files stay in the same format. Food logs use `nutrition/log.json`. The reserved nutrition file is unchanged.

## 0.2.0

Preview. Bodyweight volume uses a dated bodyweight log and a fixed force-plate percent table, shown as Lifted plus Est. bodyweight. Totals are recomputed when shown and stored workouts are not rewritten. Run and Bike log basic sessions. A weekly plan shows planned days against finished sessions, with simple progression hints. Settings is a gear button in the corner of the opened menu.

## 0.1.24

Unchecked set buttons show an empty checkbox outline. Checking a set grays out weight and reps until the set is unchecked. Rest shows a countdown in the notification while the page can still run timers. The rest-over notification stays off while the app is open and closes when the app comes back. Each template exercise has a Default rest field, and a workout started from that template uses it. Old templates without a rest time stay readable.

## 0.1.23

The screen uses a black background and separate charcoal cards, with softer green actions and blue links. A menu in the top left opens Workout, Nutrition, and Settings. The workout home screen is titled Lift and shows smaller Lift, Run, and Bike circles along the bottom. Run, Bike, and Nutrition say they are coming later. Home still repaints when a Drive sync finishes.

## 0.1.22

Home repaints when a Drive sync finishes, so workouts that just arrived show up without leaving the screen.

## 0.1.21

CSV text such as an exercise name, a note, or a workout name is prefixed with a quote when it starts with a character a spreadsheet would treat as a formula. Weights, reps, and other numbers are left as numbers. The privacy policy says a weather-location search sends only the typed place name to Open-Meteo.

## 0.1.20

The phone is asked to keep local storage, and Settings says whether that succeeded. Each week, every Phalanx file is copied into a dated backups folder, with the newest eight kept. A restore previews that copy, then merges it, so a newer record on the phone stays. Timestamps more than a day ahead are pulled back to now.

## 0.1.19

Strong imports larger than 10 MB or 100,000 rows are refused before they are parsed, and Drive downloads are capped. The page will not run inside a frame. Settings and `?safe=1` can drop the saved app copy and reload from the network without touching workouts.

## 0.1.18

GitHub Actions runs the tests, the type check, and a small lint on every push and pull request. The app is still plain JavaScript with no runtime dependencies. TypeScript and ESLint are installed only for those checks.

## 0.1.17

Bad files from Drive or this phone are repaired when that is safe, and records that cannot be repaired are skipped and written to the error log. A file from a newer format version stays read-only. A screen that fails to open shows a way back home. Two Drive files with the same name are merged into the oldest one. Finish, Save as template, and import confirm save once per session.

## 0.1.16

A new install has no name, no weather location, and no preset lifting days or times. Those fields stay empty until they are set in Settings. A record saved by an earlier install keeps its name, schedule, and location: the blank seed is older than that data, so a merge does not replace it.

## 0.1.15

The app no longer asks for or shows a gym. Profile keeps name and body weight. The home screen shows the lifting days and time only.

## 0.1.14

The workout screen has Cancel at the top. Finish is at the bottom, after the exercises and Add exercise, with Save as template directly under it. Each appears once.

## 0.1.13

The workout screen has a Finish button at the top and another after the last exercise, Add exercise, and Cancel. Both run the same finish flow, and a second tap while that flow is open does nothing.

## 0.1.12

Settings has an optional body weight. Bodyweight sets show that weight as read-only text and an Added field for a vest or pack. Assisted exercises subtract the entered weight. Finishing a workout shows the total weight moved. A profile change updates only the sets that are not checked yet.

## 0.1.11

A Drive download no longer overwrites a template or set saved while that download was in progress. Home Workout is added again if it is missing, including when the 0.1.10 seed flag is already set. A deleted Home Workout stays deleted.

## 0.1.10

Templates are managed on the Start workout screen. The bottom navigation is Workout and Settings. Opening `#/templates` returns to that picker. The first open adds a Home Workout template when that name is not already there, and does not add it again after it is deleted or renamed. Sign-in records the Google account that owns this phone. A different account is signed out of the app and cannot sync that data.

## 0.1.9

The new service-worker cache is filled from the network, not from the browser HTTP cache. GitHub Pages keeps files for ten minutes, so 0.1.8 could store the previous home screen under the new cache name.

## 0.1.8

The home screen shows Cancel workout once, on the Resume card. The in-progress row in Recent keeps its label and no longer has a second cancel button.

## 0.1.7

An in-progress workout can be cancelled from the home screen and from the workout screen. The confirmation dialog discards its sets, clears the rest timer and wake lock, and removes it from the Drive queue. A workout already copied to Drive is marked deleted so it does not come back. Templates are left as they are.

## 0.1.6

Starting a workout opens a template picker, including Empty workout. Templates can be created, renamed, edited, duplicated, and deleted. A finished workout that drifted from its template can update that template. Strong imports add a template for each workout name from the latest session, without replacing one that already exists. Templates sync in `exercise/templates.json`.

## 0.1.5

Drive file requests no longer ask for `etag`. API v3 rejected that field with HTTP 400, so the first sync after an import never uploaded. Sync now stores each file's `version` and merges by id when that version changed. A saved etag from an older build is ignored.

## 0.1.4

Drive uploads of larger files use a resumable session. Transient Drive errors retry with backoff, and opening the app again continues anything still queued. The sync dialog includes the HTTP status and Google's message, with Retry and Sign in when they apply. Settings shows the last sync time.

## 0.1.3

Every built-in Strong exercise name is an alias in `data/aliases.json`. Machine and cable stay separate. A confirmed pairing is saved on the exercise and applied first next time. Imports from 0.1.2 that stored the Strong name are moved onto the catalog exercise. Settings are grouped for a narrow screen.

## 0.1.2

Strong names are paired on import by exact text, normalized text, synonyms, word order, and a confidence score. High-confidence matches are kept. Other names become custom exercises. The exercise picker is a searchable list.

## 0.1.1

The importer reads the current Strong header, including timezone offsets, warm-up and failure sets, and units named in the header. Export keeps the older column list.

## 0.1.0

First phone build: log sets on the device, keep them in IndexedDB, and sync versioned JSON to a Phalanx folder on Google Drive. No server and no build step.
