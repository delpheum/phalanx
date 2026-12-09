import { PICKER_API_KEY } from '../../config.js';
import { getToken, revokeToken, signIn } from '../auth.js';
import { getDoc, listDocs, readSettings, saveRecordFile, seedIfEmpty, setMeta } from '../db.js';
import { clearAll } from '../db.js';
import { ask } from '../dialog.js';
import { clear, field, h } from '../dom.js';
import { commitStrongImport } from '../import-run.js';
import { matchExercise } from '../names.js';
import { FILES } from '../model.js';
import { applySettings, downloadBlob } from '../prefs.js';
import { parseStrongCsv } from '../strong-csv.js';
import {
  backupNow,
  buildExportCsv,
  deleteAllData,
  flush,
  listBackups,
  paintStatus,
  queueLength,
  restoreBackup,
  restoreRevision,
  revisionsFor,
  scheduleSync,
} from '../sync.js';
import { resetDriveCache } from '../drive.js';
import { displayUnit } from '../units.js';
import { nowIso, weekStartKey } from '../time.js';

let current = null;

function choice(name, value, selected, label) {
  return h('label', { class: 'choice' },
    h('input', { type: 'radio', name, value, checked: selected === value }),
    label,
  );
}

export async function render(root, { navigate }) {
  current = await readSettings();
  const status = h('p', { class: 'hint', 'data-sync': '1' }, 'Saved on this phone.');
  const message = h('p', { class: 'live', 'aria-live': 'polite' });

  async function save(partial) {
    current = { ...current, ...partial };
    applySettings(current);
    await saveRecordFile(FILES.settings, 'phalanx.core.settings', [{ ...current, updatedAt: nowIso() }]);
    scheduleSync();
    message.textContent = 'Saved on this phone.';
  }

  function radios(name, value, options) {
    const box = h('div', { class: 'choices' }, options.map(([id, label]) => choice(name, id, value, label)));
    box.addEventListener('change', (event) => {
      if (event.target.name === name) save({ [name]: event.target.value });
    });
    return box;
  }

  const plates = h('input', { value: (current.platesLb || []).join(', '), inputmode: 'decimal', 'aria-label': 'Plates in pounds' });
  const bar = h('input', { value: String(current.barWeightLb ?? 45), inputmode: 'decimal', 'aria-label': 'Bar weight in pounds' });
  const jump = h('input', { value: String(current.weightJumpLb ?? 5), inputmode: 'decimal', 'aria-label': 'Smallest weight jump in pounds' });
  const town = h('input', { value: current.weatherTown || '', autocomplete: 'off', 'aria-label': 'Weather town' });
  const region = h('input', { value: current.weatherRegion || '', autocomplete: 'off', maxlength: '2', 'aria-label': 'State' });

  function saveEquipment() {
    const platesLb = plates.value.split(/[^0-9.]+/).map(Number).filter((n) => n > 0);
    const barWeightLb = Number(bar.value);
    const weightJumpLb = Number(jump.value);
    if (!platesLb.length || !(barWeightLb > 0) || !(weightJumpLb > 0)) {
      message.textContent = 'Enter a bar weight, at least one plate, and a weight jump.';
      return;
    }
    save({ platesLb, barWeightLb, weightJumpLb });
  }

  const dataBox = h('div', { class: 'stack' });

  root.replaceChildren(h('main', { class: 'screen' },
    h('header', { class: 'top' },
      h('button', { type: 'button', class: 'text-btn', onclick: () => navigate('#/') }, 'Back'),
      h('h1', {}, 'Settings'),
      status,
    ),
    message,
    h('section', { class: 'card' },
      h('h2', {}, 'Units'),
      radios('units', current.units, [['imperial', 'Imperial (lb)'], ['metric', 'Metric (kg)']]),
      h('p', { class: 'hint' }, 'Switching units does not change numbers already logged. New entries use the unit you pick. Food portions, when that module exists, stay in grams.'),
    ),
    h('section', { class: 'card' },
      h('h2', {}, 'Equipment'),
      field('Bar weight (lb)', bar),
      field('Plates on hand (lb)', plates),
      field('Smallest jump (lb)', jump),
      h('button', { type: 'button', class: 'btn ghost', onclick: saveEquipment }, 'Save equipment'),
      h('p', { class: 'hint' }, 'Default is a 45 lb bar and plates of 45, 35, 25, 10, 5, and 2.5, with a 5 lb jump. The plate calculator arrives in a later version.'),
    ),
    h('section', { class: 'card' },
      h('h2', {}, 'Previous column'),
      radios('previousMode', current.previousMode, [['last', 'Last session'], ['best', 'Best set']]),
    ),
    h('section', { class: 'card' },
      h('h2', {}, 'Time and week'),
      radios('timeFormat', current.timeFormat, [['12', '12-hour'], ['24', '24-hour']]),
      radios('weekStart', current.weekStart, [['monday', 'Week starts Monday'], ['sunday', 'Week starts Sunday']]),
      h('p', { class: 'hint' }, `This week starts ${weekStartKey(new Date(), current.weekStart || 'monday')}. Stored timestamps stay in Eastern Time.`),
    ),
    h('section', { class: 'card' },
      h('h2', {}, 'Screen and look'),
      h('label', { class: 'choice' },
        h('input', {
          type: 'checkbox',
          checked: current.keepAwake !== false,
          onchange: (event) => save({ keepAwake: event.target.checked }),
        }),
        'Keep the screen awake during a workout',
      ),
      radios('theme', current.theme || 'system', [['system', 'Match the phone'], ['dark', 'Dark'], ['light', 'Light']]),
      h('label', { class: 'choice' },
        h('input', {
          type: 'checkbox',
          checked: current.bigText !== false,
          onchange: (event) => save({ bigText: event.target.checked }),
        }),
        'Bigger text and buttons',
      ),
    ),
    h('section', { class: 'card' },
      h('h2', {}, 'Weather town'),
      field('Town', town),
      field('State', region),
      h('button', {
        type: 'button',
        class: 'btn ghost',
        onclick: () => {
          const weatherTown = town.value.trim();
          const weatherRegion = region.value.trim();
          if (!weatherTown || weatherTown.length > 40 || /\d/.test(weatherTown)) {
            message.textContent = 'Enter a town name, not a street address.';
            return;
          }
          save({ weatherTown, weatherRegion: weatherRegion || '' });
        },
      }, 'Save town'),
      h('p', { class: 'hint' }, 'Town only. Phalanx never stores a street address. This version does not look up the weather.'),
    ),
    h('section', { class: 'card' },
      h('h2', {}, 'Strong CSV'),
      h('p', { class: 'hint' }, 'Import reads comma and semicolon files, including Strong’s kilogram layout. Export writes Date, Workout Name, Duration, Exercise Name, Set Order, Weight, Reps, Distance, Seconds, Notes, Workout Notes, RPE.'),
      h('input', {
        type: 'file',
        accept: '.csv,text/csv',
        'aria-label': 'Strong CSV file',
        onchange: (event) => importFile(event.target.files?.[0], message, navigate),
      }),
      h('button', { type: 'button', class: 'btn ghost', onclick: () => exportCsv(message) }, 'Export Strong CSV'),
    ),
    h('section', { class: 'card' },
      h('h2', {}, 'Data'),
      h('button', { type: 'button', class: 'btn ghost', onclick: () => syncNow(message) }, 'Sync now'),
      h('button', { type: 'button', class: 'btn ghost', onclick: () => runBackup(message) }, 'Back up now'),
      h('button', { type: 'button', class: 'btn ghost', onclick: () => showBackups(dataBox, message) }, 'Restore a backup'),
      h('button', { type: 'button', class: 'btn ghost', onclick: () => showRevisions(dataBox, message) }, 'Earlier Drive version'),
      dataBox,
      h('button', {
        type: 'button',
        class: 'btn danger',
        onclick: () => erase(root, message, navigate),
      }, 'Delete all Phalanx data'),
      h('p', { class: 'hint' }, PICKER_API_KEY
        ? 'Google Picker is configured for a later release.'
        : 'Google Picker has no API key yet (config.js PICKER_API_KEY). v1.0 does not need it.'),
    ),
    h('section', { class: 'card' },
      h('h2', {}, 'Account'),
      h('p', {}, getToken() ? 'Signed in to Google.' : 'Not signed in. Workouts stay on this phone until you sign in.'),
      getToken()
        ? h('button', { type: 'button', class: 'btn danger', onclick: () => signOut(root, navigate) }, 'Sign out')
        : h('button', { type: 'button', class: 'btn ghost', onclick: () => doSignIn(message, root, navigate) }, 'Sign in with Google'),
      h('p', {}, h('a', { href: './privacy.html' }, 'Privacy policy')),
    ),
    h('nav', { class: 'nav' },
      h('a', { href: '#/' }, 'Workout'),
      h('a', { href: '#/settings', 'aria-current': 'page' }, 'Settings'),
    ),
  ));
  paintStatus();
}

async function importFile(file, message, navigate) {
  if (!file) return;
  const parsed = parseStrongCsv(await file.text(), {
    weightUnit: displayUnit(current),
    distanceUnit: current.units === 'metric' ? 'km' : 'mi',
  });
  if (!parsed.ok) {
    message.textContent = parsed.error;
    return;
  }
  const exerciseDoc = await getDoc(FILES.exercises);
  const exercises = exerciseDoc?.records || [];
  const binding = {};
  const unknown = [];
  const names = new Set();
  for (const session of parsed.sessions) {
    for (const set of session.sets) names.add(set.strongName);
  }
  for (const name of names) {
    const found = matchExercise(name, exercises);
    if (found) binding[name] = { exerciseId: found.id, exerciseName: found.name };
    else unknown.push(name);
  }
  await setMeta('pendingImport', {
    sessions: parsed.sessions,
    binding,
    unknown,
    restRowsSkipped: parsed.restRowsSkipped,
    warnings: parsed.warnings,
  });
  if (unknown.length) {
    navigate('#/pair');
    return;
  }
  const count = await commitStrongImport({ parsedSessions: parsed.sessions, binding, exercises });
  message.textContent = `Imported ${count} workout${count === 1 ? '' : 's'}.`;
}

async function exportCsv(message) {
  const csv = await buildExportCsv();
  const lines = csv.trim().split(/\r\n/).length;
  if (lines < 2) {
    message.textContent = 'No finished workouts to export yet. Sample workouts stay on this phone.';
    return;
  }
  const name = `strong-backup-${weekStartKey(new Date(), current.weekStart || 'monday')}.csv`;
  downloadBlob(name, csv, 'text/csv');
  if (getToken() && navigator.onLine) {
    try {
      const { uploadToFolder } = await import('../drive.js');
      await uploadToFolder(getToken(), 'exports', name, csv, 'text/csv');
      message.textContent = 'Exported a Strong CSV on this phone and to the exports folder.';
      return;
    } catch {
      // The file already downloaded.
    }
  }
  message.textContent = 'Exported a Strong CSV on this phone.';
}

async function syncNow(message) {
  if (!getToken()) {
    message.textContent = 'Sign in to sync with Google Drive.';
    return;
  }
  message.textContent = 'Syncing…';
  await flush();
  message.textContent = await (await import('../sync.js')).statusText();
}

async function runBackup(message) {
  try {
    const backup = await backupNow();
    message.textContent = `Backup saved on Google Drive as ${backup.name}.`;
  } catch (error) {
    message.textContent = error.message || 'The backup did not finish.';
  }
}

async function showBackups(box, message) {
  clear(box);
  try {
    const files = await listBackups();
    if (!files.length) {
      box.append(h('p', { class: 'hint' }, 'No backups in the exports folder yet.'));
      return;
    }
    box.append(h('p', { class: 'hint' }, 'Restore merges the backup into this phone by id, so a newer set already here stays.'));
    for (const file of files) {
      box.append(h('button', {
        type: 'button',
        class: 'btn ghost',
        onclick: async () => {
          await restoreBackup(file.id);
          message.textContent = `Restored ${file.name}.`;
        },
      }, file.name));
    }
  } catch (error) {
    message.textContent = error.message || 'Backups could not be listed.';
  }
}

async function showRevisions(box, message) {
  clear(box);
  const docs = await listDocs();
  const keys = docs.map((entry) => entry.key).filter((key) => key.endsWith('.json') && !key.startsWith('exports/'));
  const select = h('select', { 'aria-label': 'File' }, keys.map((key) => h('option', { value: key }, key)));
  const list = h('div', { class: 'stack' });
  box.append(select, h('button', {
    type: 'button',
    class: 'btn ghost',
    onclick: async () => {
      clear(list);
      try {
        const { revisions } = await revisionsFor(select.value);
        if (!revisions.length) {
          list.append(h('p', { class: 'hint' }, 'Drive has no earlier version of that file yet.'));
          return;
        }
        for (const revision of revisions.slice().reverse()) {
          list.append(h('button', {
            type: 'button',
            class: 'btn ghost',
            onclick: async () => {
              await restoreRevision(select.value, revision.id);
              message.textContent = 'Merged that Drive version into the phone copy.';
            },
          }, revision.modifiedTime || revision.id));
        }
      } catch (error) {
        message.textContent = error.message || 'Earlier versions could not be loaded.';
      }
    },
  }, 'Load versions'), list);
}

async function erase(root, message, navigate) {
  const yes = await ask(root, {
    title: 'Delete all Phalanx data?',
    text: 'Phalanx saves a final backup to the exports folder on Google Drive, then deletes the Phalanx files it created and the copy on this phone.',
    confirmLabel: 'Delete',
    danger: true,
    phrase: 'delete phalanx',
  });
  if (!yes) return;
  try {
    const backup = await deleteAllData();
    await setMeta('flash', `Deleted. Final backup: ${backup.name}.`);
    navigate('#/');
  } catch (error) {
    message.textContent = error.message || 'Delete did not finish. Nothing was removed.';
  }
}

async function signOut(root, navigate) {
  const waiting = await queueLength();
  const yes = await ask(root, {
    title: 'Sign out?',
    text: waiting
      ? `Sign out and remove workouts from this phone? ${waiting} changes have not reached Google Drive and will be removed from this phone. Anything already synced stays on Drive.`
      : 'Sign out and remove the copy of your workouts from this phone? Files already on Google Drive stay there.',
    confirmLabel: 'Sign out',
    danger: true,
  });
  if (!yes) return;
  await revokeToken();
  await clearAll();
  resetDriveCache();
  await seedIfEmpty({ sample: false });
  navigate('#/');
}

async function doSignIn(message, root, navigate) {
  try {
    const ok = await signIn();
    if (!ok) {
      message.textContent = 'Google sign-in did not finish. Workouts stay on this phone.';
      return;
    }
    scheduleSync();
    render(root, { navigate });
  } catch (error) {
    message.textContent = error.message || 'Google sign-in could not load.';
  }
}

export function destroy() {}
