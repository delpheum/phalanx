import { APP_VERSION, PICKER_API_KEY } from '../../config.js';
import { getToken, revokeToken, signIn } from '../auth.js';
import { getDoc, getMeta, listDocs, readSettings, saveRecordFile, seedIfEmpty, setMeta } from '../db.js';
import { clearAll } from '../db.js';
import { ask, reportError } from '../dialog.js';
import { clear, field, h } from '../dom.js';
import { openExercisePicker } from '../exercise-pick.js';
import { commitStrongImport, rebindStrongName } from '../import-run.js';
import { withCatalog } from '../catalog.js';
import { bindingFromDecisions, customExerciseFromStrong, pairingDecision } from '../names.js';
import { collectSessions, FILES } from '../model.js';
import { ensureStarterTemplates } from '../template-store.js';
import { applySettings, downloadBlob } from '../prefs.js';
import { IMPORT_MAX_BYTES, importLimitMessage } from '../limits.js';
import { requestPersistentStorage, storageLabel } from '../persist-storage.js';
import { parseStrongCsv } from '../strong-csv.js';
import {
  backupNow,
  clearOwnerOnSignOut,
  buildExportCsv,
  deleteAllData,
  flush,
  listBackups,
  listWeeklyBackups,
  loadWeeklyBackup,
  paintStatus,
  queueLength,
  restoreBackup,
  restoreWeeklyBackup,
  restoreRevision,
  revisionsFor,
  scheduleSync,
} from '../sync.js';
import { resetDriveCache } from '../drive.js';
import { displayLocation, formatPlace, geocodeSearchUrl } from '../places.js';
import { bodyWeightUnit, convertWeight, displayUnit, distancePreference, trimNum } from '../units.js';
import { nowIso, weekStartKey } from '../time.js';

let current = null;

function binarySwitch({ value, offValue, offLabel, onValue, onLabel, label, onChange }) {
  const off = h('button', {
    type: 'button',
    class: 'switch-end',
    'aria-pressed': value === offValue ? 'true' : 'false',
  }, offLabel);
  const on = h('button', {
    type: 'button',
    class: 'switch-end',
    'aria-pressed': value === onValue ? 'true' : 'false',
  }, onLabel);
  const input = h('input', {
    type: 'checkbox',
    role: 'switch',
    'aria-label': label,
    checked: value === onValue,
  });
  function apply(next) {
    input.checked = next === onValue;
    off.setAttribute('aria-pressed', next === offValue ? 'true' : 'false');
    on.setAttribute('aria-pressed', next === onValue ? 'true' : 'false');
    onChange(next);
  }
  input.addEventListener('change', () => apply(input.checked ? onValue : offValue));
  off.addEventListener('click', () => apply(offValue));
  on.addEventListener('click', () => apply(onValue));
  return h('div', { class: 'switch-row' },
    off,
    h('label', { class: 'switch' }, input, h('span', { class: 'switch-ui', 'aria-hidden': 'true' })),
    on,
  );
}

function toggleSwitch({ label, checked, onChange }) {
  const input = h('input', {
    type: 'checkbox',
    role: 'switch',
    'aria-label': label,
    checked,
  });
  input.addEventListener('change', () => onChange(input.checked));
  return h('label', { class: 'switch-line' },
    h('span', {}, label),
    h('span', { class: 'switch' }, input, h('span', { class: 'switch-ui', 'aria-hidden': 'true' })),
  );
}

function choicePicker(label, value, options, onChange) {
  return field(label, h('select', {
    'aria-label': label,
    onchange: (event) => onChange(event.target.value),
  }, options.map(([id, text]) => h('option', { value: id, selected: value === id }, text))));
}

function locationSummary(settings) {
  const label = displayLocation(settings);
  const lat = Number(settings?.weatherLat);
  const lon = Number(settings?.weatherLon);
  if (!label || !Number.isFinite(lat) || !Number.isFinite(lon)) {
    return 'Pick a suggestion to store coordinates. Offline, the saved name stays.';
  }
  return `Saved ${label} (${lat.toFixed(2)}, ${lon.toFixed(2)}). Phalanx does not store a street address.`;
}

function locationBlock(getCurrent, save) {
  const input = h('input', {
    value: displayLocation(getCurrent()),
    autocomplete: 'off',
    role: 'combobox',
    'aria-autocomplete': 'list',
    'aria-expanded': 'false',
    'aria-label': 'Location',
    'aria-controls': 'location-suggestions',
  });
  const list = h('ul', { class: 'suggest', id: 'location-suggestions', role: 'listbox', hidden: true });
  const status = h('p', { class: 'hint' }, locationSummary(getCurrent()));
  let timer = 0;
  let controller = null;
  let shown = [];
  let active = -1;
  let reportedLookup = false;

  function closeList() {
    list.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    active = -1;
  }

  function markActive() {
    const buttons = [...list.querySelectorAll('button')];
    buttons.forEach((button, index) => {
      button.setAttribute('aria-selected', index === active ? 'true' : 'false');
    });
    if (buttons[active]) input.setAttribute('aria-activedescendant', buttons[active].id);
    else input.removeAttribute('aria-activedescendant');
  }

  function paint(results) {
    shown = results;
    active = -1;
    list.replaceChildren();
    if (!results.length) {
      closeList();
      status.textContent = 'No matching places. The saved location stays.';
      return;
    }
    results.forEach((place, index) => {
      const formatted = formatPlace(place);
      const button = h('button', {
        type: 'button',
        role: 'option',
        id: `location-opt-${index}`,
        'aria-selected': 'false',
      }, formatted?.label || place.name);
      button.addEventListener('mousedown', (event) => event.preventDefault());
      button.addEventListener('click', () => choose(place));
      list.append(h('li', {}, button));
    });
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
  }

  async function choose(place) {
    const formatted = formatPlace(place);
    if (!formatted) return;
    input.value = formatted.label;
    closeList();
    await save({
      weatherTown: formatted.label,
      weatherRegion: formatted.region,
      weatherLat: formatted.latitude,
      weatherLon: formatted.longitude,
    });
    status.textContent = locationSummary(getCurrent());
  }

  async function search(query) {
    if (navigator.onLine === false) {
      closeList();
      status.textContent = locationSummary(getCurrent());
      if (!reportedLookup) {
        reportedLookup = true;
        reportError('You are offline, so place suggestions are unavailable. The saved location stays.', 'Suggestions unavailable');
      }
      return;
    }
    controller?.abort();
    const local = new AbortController();
    controller = local;
    try {
      const response = await fetch(geocodeSearchUrl(query), { signal: local.signal });
      if (!response.ok) throw new Error('lookup failed');
      const data = await response.json();
      if (local.signal.aborted) return;
      paint(Array.isArray(data.results) ? data.results : []);
    } catch (error) {
      if (error?.name === 'AbortError') return;
      closeList();
      status.textContent = locationSummary(getCurrent());
      if (!reportedLookup) {
        reportedLookup = true;
        reportError('Place suggestions are unavailable right now. The saved location stays.', 'Suggestions unavailable');
      }
    }
  }

  input.addEventListener('input', () => {
    window.clearTimeout(timer);
    const query = input.value.trim();
    if (query.length < 2) {
      closeList();
      status.textContent = locationSummary(getCurrent());
      return;
    }
    timer = window.setTimeout(() => search(query), 300);
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      closeList();
      input.value = displayLocation(getCurrent());
      status.textContent = locationSummary(getCurrent());
      return;
    }
    if (list.hidden || !shown.length) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      active = Math.min(shown.length - 1, active + 1);
      markActive();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      active = Math.max(0, active - 1);
      markActive();
    } else if (event.key === 'Enter' && shown[active]) {
      event.preventDefault();
      choose(shown[active]);
    }
  });
  input.addEventListener('blur', () => {
    window.setTimeout(() => {
      closeList();
      input.value = displayLocation(getCurrent());
    }, 200);
  });

  return h('div', { class: 'stack' },
    h('label', { class: 'field' }, h('span', {}, 'Town, state'), input),
    list,
    status,
  );
}

function setImportNote(note, text, tone) {
  note.className = tone ? `import-note ${tone}` : 'import-note';
  note.textContent = text;
}

export async function render(root, { navigate }) {
  current = await readSettings();
  const [profileDoc, docs, owner] = await Promise.all([
    getDoc(FILES.profile),
    listDocs(),
    getMeta('dataOwner'),
  ]);
  let profile = profileDoc?.records?.find((record) => record && !record.deleted) || {};
  const loggedCount = collectSessions(docs).filter((session) => session && !session.deleted && !session.sample && session.endedAt).length;
  async function saveProfile(partial) {
    profile = { ...profile, ...partial, updatedAt: nowIso(), deleted: false };
    delete profile.gym;
    await saveRecordFile(FILES.profile, 'phalanx.core.profile', [profile]);
    scheduleSync();
    message.textContent = 'Saved on this phone.';
  }
  const status = h('p', { class: 'hint', 'data-sync': '1' }, 'Saved on this phone.');
  const message = h('p', { class: 'live', 'aria-live': 'polite' });

  async function save(partial) {
    const previous = current;
    current = { ...current, ...partial };
    applySettings(current);
    try {
      await saveRecordFile(FILES.settings, 'phalanx.core.settings', [{ ...current, updatedAt: nowIso() }]);
      scheduleSync();
      message.textContent = 'Saved on this phone.';
    } catch (error) {
      current = previous;
      applySettings(current);
      reportError(error?.message || 'Settings could not be saved on this phone.', 'Could not save');
    }
  }

  const plates = h('input', { value: (current.platesLb || []).join(', '), inputmode: 'decimal', 'aria-label': 'Plates in pounds' });
  const bar = h('input', { value: String(current.barWeightLb ?? 45), inputmode: 'decimal', 'aria-label': 'Bar weight in pounds' });
  const jump = h('input', { value: String(current.weightJumpLb ?? 5), inputmode: 'decimal', 'aria-label': 'Smallest weight jump in pounds' });
  const importNote = h('p', { class: 'import-note', 'aria-live': 'polite' });
  const review = h('div', { class: 'stack' });
  paintReview(review, await getMeta('importPairings'));
  const weekHint = h('p', { class: 'hint' }, `This week starts ${weekStartKey(new Date(), current.weekStart || 'monday')}. Stored timestamps stay in Eastern Time.`);

  function saveEquipment() {
    const platesLb = plates.value.split(/[^0-9.]+/).map(Number).filter((n) => n > 0);
    const barWeightLb = Number(bar.value);
    const weightJumpLb = Number(jump.value);
    if (!platesLb.length || !(barWeightLb > 0) || !(weightJumpLb > 0)) {
      reportError('Enter a bar weight, at least one plate, and a weight jump.', 'Equipment was not saved');
      return;
    }
    save({ platesLb, barWeightLb, weightJumpLb });
  }

  const dataBox = h('div', { class: 'stack' });

  const nameInput = h('input', { value: profile.name || '', autocomplete: 'name', 'aria-label': 'Name' });
  const bodyUnitNow = bodyWeightUnit(current);
  const bodyShown = current.bodyWeight == null
    ? ''
    : trimNum(convertWeight(current.bodyWeight, current.bodyWeightUnit || bodyUnitNow, bodyUnitNow));
  const bodyInput = h('input', {
    value: bodyShown,
    inputmode: 'decimal',
    autocomplete: 'off',
    'aria-label': 'Body weight',
  });
  const restStep = h('input', { value: String(current.restIncrement ?? 30), inputmode: 'numeric', 'aria-label': 'Rest timer step in seconds' });
  const restMain = h('input', { value: String(current.restMainSec ?? 150), inputmode: 'numeric', 'aria-label': 'Main lift rest in seconds' });
  const restAccessory = h('input', { value: String(current.restAccessorySec ?? 90), inputmode: 'numeric', 'aria-label': 'Accessory rest in seconds' });

  root.replaceChildren(h('main', { class: 'screen' },
    h('header', { class: 'top' },
      h('button', { type: 'button', class: 'text-btn', onclick: () => navigate('#/') }, 'Back'),
      h('h1', {}, 'Settings'),
      status,
    ),
    message,
    h('section', { class: 'card' },
      h('h2', {}, 'Profile'),
      field('Name', nameInput),
      field(`Body weight (${bodyUnitNow})`, bodyInput),
      h('button', {
        type: 'button',
        class: 'btn ghost',
        onclick: () => {
          saveProfile({ name: nameInput.value.trim() });
          const raw = bodyInput.value.trim();
          const bodyWeight = raw === '' ? null : Number(raw.replace(',', '.'));
          save({
            bodyWeight: raw === '' || !Number.isFinite(bodyWeight) || bodyWeight < 0 ? null : bodyWeight,
            bodyWeightUnit: bodyUnitNow,
          });
        },
      }, 'Save profile'),
    ),
    h('section', { class: 'card' },
      h('h2', {}, 'Appearance'),
      choicePicker('Theme', current.theme || 'system', [
        ['system', 'Match the phone'],
        ['dark', 'Dark'],
        ['light', 'Light'],
      ], (theme) => save({ theme })),
      toggleSwitch({
        label: 'Bigger text and buttons',
        checked: current.bigText !== false,
        onChange: (bigText) => save({ bigText }),
      }),
    ),
    h('section', { class: 'card' },
      h('h2', {}, 'Workout'),
      toggleSwitch({
        label: 'Lock completed sets',
        checked: current.lockCompleted === true,
        onChange: (lockCompleted) => save({ lockCompleted }),
      }),
      toggleSwitch({
        label: 'Confirm before deleting a set',
        checked: current.confirmDeleteSet !== false,
        onChange: (confirmDeleteSet) => save({ confirmDeleteSet }),
      }),
      choicePicker('Previous set from', current.previousSource === 'routine' ? 'routine' : 'any', [
        ['any', 'Any workout'],
        ['routine', 'Same routine'],
      ], (previousSource) => save({ previousSource })),
      choicePicker('Unfinished sets', current.incompleteSets || 'ask', [
        ['ask', 'Ask every time'],
        ['target', 'Log as target'],
        ['discard', 'Discard'],
      ], (incompleteSets) => save({ incompleteSets })),
      toggleSwitch({
        label: 'Ask to update template',
        checked: current.askUpdateTemplate !== false,
        onChange: (askUpdateTemplate) => save({ askUpdateTemplate }),
      }),
      field('Bar weight (lb)', bar),
      field('Plates on hand (lb)', plates),
      field('Smallest jump (lb)', jump),
      h('button', { type: 'button', class: 'btn ghost', onclick: saveEquipment }, 'Save equipment'),
    ),
    h('section', { class: 'card' },
      h('h2', {}, 'Rest timer'),
      field('Step (seconds)', restStep),
      field('Main lift rest (seconds)', restMain),
      field('Accessory rest (seconds)', restAccessory),
      h('button', {
        type: 'button',
        class: 'btn ghost',
        onclick: () => {
          const restIncrement = Number(restStep.value);
          const restMainSec = Number(restMain.value);
          const restAccessorySec = Number(restAccessory.value);
          if (!(restIncrement > 0) || !(restMainSec > 0) || !(restAccessorySec > 0)) {
            reportError('Enter rest times in seconds.', 'Rest timer');
            return;
          }
          save({ restIncrement, restMainSec, restAccessorySec });
        },
      }, 'Save rest times'),
      toggleSwitch({
        label: 'Start the timer when a set is checked',
        checked: current.restAutoStart !== false,
        onChange: (restAutoStart) => save({ restAutoStart }),
      }),
      toggleSwitch({
        label: 'Vibrate when rest ends',
        checked: current.restVibrate !== false,
        onChange: (restVibrate) => save({ restVibrate }),
      }),
      choicePicker('Sound', current.restSound || 'beep', [
        ['none', 'None'],
        ['beep', 'Beep'],
        ['chime', 'Chime'],
      ], (restSound) => save({ restSound })),
    ),
    h('section', { class: 'card' },
      h('h2', {}, 'Units and localization'),
      h('p', { class: 'hint' }, 'Body weight'),
      binarySwitch({
        value: bodyWeightUnit(current),
        offValue: 'lb',
        offLabel: 'lb',
        onValue: 'kg',
        onLabel: 'kg',
        label: 'Body weight unit',
        onChange: (bodyUnit) => save({ bodyUnit }),
      }),
      h('p', { class: 'hint' }, 'Lifting weight'),
      binarySwitch({
        value: displayUnit(current),
        offValue: 'lb',
        offLabel: 'lb',
        onValue: 'kg',
        onLabel: 'kg',
        label: 'Lifting weight unit',
        onChange: (liftUnit) => save({ liftUnit, units: liftUnit === 'kg' ? 'metric' : 'imperial' }),
      }),
      h('p', { class: 'hint' }, 'Distance'),
      binarySwitch({
        value: distancePreference(current),
        offValue: 'mi',
        offLabel: 'mi',
        onValue: 'km',
        onLabel: 'km',
        label: 'Distance unit',
        onChange: (distanceUnit) => save({ distanceUnit }),
      }),
      h('p', { class: 'hint' }, 'Clock'),
      binarySwitch({
        value: current.timeFormat || '12',
        offValue: '12',
        offLabel: '12h',
        onValue: '24',
        onLabel: '24h',
        label: 'Time format',
        onChange: (timeFormat) => save({ timeFormat }),
      }),
      h('p', { class: 'hint' }, 'Week starts'),
      binarySwitch({
        value: current.weekStart || 'monday',
        offValue: 'sunday',
        offLabel: 'Sun',
        onValue: 'monday',
        onLabel: 'Mon',
        label: 'First weekday',
        onChange: (weekStart) => {
          weekHint.textContent = `This week starts ${weekStartKey(new Date(), weekStart)}. Stored timestamps stay in Eastern Time.`;
          save({ weekStart });
        },
      }),
      weekHint,
      locationBlock(() => current, save),
    ),
    h('section', { class: 'card' },
      h('h2', {}, 'Advanced'),
      toggleSwitch({
        label: 'Keep the screen awake during a workout',
        checked: current.keepAwake !== false,
        onChange: (keepAwake) => save({ keepAwake }),
      }),
      choicePicker('1RM formula', current.oneRm || 'epley', [
        ['epley', 'Epley'],
        ['brzycki', 'Brzycki'],
        ['hybrid', 'Hybrid average'],
      ], (oneRm) => save({ oneRm })),
    ),
    h('section', { class: 'card' },
      h('h2', {}, 'Data'),
      h('p', { class: 'hint' }, 'Import reads Strong’s current header and the older Exercise Name layout. The result stays next to the file control. Export still writes the older columns.'),
      h('div', { class: 'import-slot' },
        h('input', {
          type: 'file',
          accept: '.csv,text/csv',
          'aria-label': 'Strong CSV file',
          onchange: (event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            importFile(file, importNote, navigate, review);
          },
        }),
        importNote,
      ),
      review,
      h('button', { type: 'button', class: 'btn ghost', onclick: () => exportCsv(message) }, 'Export Strong CSV'),
      h('p', { class: 'hint', 'data-last-sync': '1' }, 'Not synced yet.'),
      h('button', { type: 'button', class: 'btn ghost', onclick: () => syncNow(message) }, 'Sync now'),
      h('button', { type: 'button', class: 'btn ghost', onclick: () => runBackup(message) }, 'Back up now'),
      h('button', { type: 'button', class: 'btn ghost', onclick: () => showBackups(dataBox, message) }, 'Restore a backup'),
      h('button', { type: 'button', class: 'btn ghost', onclick: () => showRevisions(dataBox, message) }, 'Earlier Drive version'),
      dataBox,
      h('p', {}, getToken()
        ? `Signed in as ${owner?.email || 'your Google account'}.`
        : 'Not signed in. Workouts stay on this phone until you sign in.'),
      getToken()
        ? h('button', { type: 'button', class: 'btn danger', onclick: () => signOut(root, navigate) }, 'Sign out')
        : h('button', { type: 'button', class: 'btn ghost', onclick: () => doSignIn(message, root, navigate) }, 'Sign in with Google'),
      h('button', {
        type: 'button',
        class: 'btn danger',
        onclick: () => erase(root, message, navigate),
      }, 'Delete all Phalanx data'),
      h('p', { class: 'hint' }, PICKER_API_KEY
        ? 'Google Picker is configured for a later release.'
        : 'Google Picker has no API key yet (config.js PICKER_API_KEY). v0.1 does not need it.'),
    ),
    h('section', { class: 'card' },
      h('h2', {}, 'About'),
      h('p', { id: 'storage-status' }, storageLabel(await requestPersistentStorage().catch(() => ({ kept: false })))),
      h('p', {}, h('a', { href: './privacy.html' }, 'Privacy policy')),
      h('button', {
        type: 'button',
        class: 'btn ghost',
        onclick: () => { location.assign(new URL('./safe.html', location.href).href); },
      }, 'Reload a fresh copy'),
      h('p', { class: 'hint' }, 'Clears the saved app copy on this phone and loads Phalanx again. Workouts on this phone and on Drive stay.'),
    ),
    h('footer', { class: 'about-foot' },
      h('p', {}, `Phalanx ${APP_VERSION}`),
      h('p', {}, `Workouts logged: ${loggedCount}`),
    ),
    h('nav', { class: 'nav' },
      h('a', { href: '#/' }, 'Workout'),
      h('a', { href: '#/settings', 'aria-current': 'page' }, 'Settings'),
    ),
  ));
  paintStatus();
}

function pairingRecord(decision) {
  const created = Boolean(decision.created || decision.status === 'create');
  return {
    strongName: decision.strongName,
    status: created ? 'create' : 'matched',
    exerciseId: decision.exerciseId,
    exerciseName: decision.exerciseName || decision.strongName,
    equipment: decision.equipment || 'other',
    type: decision.type || 'weights',
    confidence: decision.confidence || 0,
    method: decision.method || (created ? 'create' : 'matched'),
    created,
  };
}

function describePairing(row) {
  const target = row.created ? `New exercise · ${row.exerciseName}` : row.exerciseName;
  const percent = Number.isFinite(Number(row.confidence)) ? `${Math.round(Number(row.confidence) * 100)}%` : '';
  return percent ? `${target} · ${percent}` : target;
}

function mergePairings(existing, incoming) {
  const map = new Map((Array.isArray(existing) ? existing : []).map((row) => [row.strongName, row]));
  for (const row of incoming) map.set(row.strongName, row);
  return [...map.values()].sort((a, b) => String(a.strongName).localeCompare(String(b.strongName)));
}

function importNoteText(count, decisions, parsed) {
  const created = decisions.filter((row) => row.created).length;
  const matched = decisions.length - created;
  const parts = [`Imported ${count} workout${count === 1 ? '' : 's'}.`];
  if (matched) parts.push(`Auto-paired ${matched}.`);
  if (created) parts.push(`Added ${created} custom exercise${created === 1 ? '' : 's'}.`);
  if (parsed.restRowsSkipped) parts.push(`Skipped ${parsed.restRowsSkipped} rest-timer rows.`);
  if (parsed.warnings?.length) parts.push(parsed.warnings.slice(0, 2).join(' '));
  return parts.join(' ');
}

function paintReview(box, rows) {
  clear(box);
  const list = Array.isArray(rows) ? rows : [];
  if (!list.length) return;
  box.append(
    h('h3', {}, 'Imported exercise names'),
    h('p', { class: 'hint' }, 'Paired on import. Change one if it should be a different exercise.'),
  );
  for (const row of list) {
    box.append(h('div', { class: 'pair-row' },
      h('div', {},
        h('p', {}, row.strongName),
        h('p', { class: 'hint' }, describePairing(row)),
      ),
      h('button', {
        type: 'button',
        class: 'btn ghost',
        onclick: () => changePairing(box, list, row),
      }, 'Change'),
    ));
  }
}

async function changePairing(box, rows, row) {
  const exerciseDoc = await getDoc(FILES.exercises);
  const exercises = withCatalog(exerciseDoc?.records || []);
  const picked = await openExercisePicker({
    exercises,
    title: row.strongName,
    hint: 'Choose the exercise this Strong name should use.',
    selectedId: row.created ? '' : row.exerciseId,
    allowCreate: true,
    createLabel: 'Keep as its own exercise',
  });
  if (!picked) return;
  const custom = customExerciseFromStrong(row.strongName);
  const next = picked.create
    ? {
      exerciseId: row.created ? row.exerciseId : crypto.randomUUID(),
      exerciseName: custom.name,
      equipment: custom.equipment,
      type: custom.type,
      created: true,
      status: 'create',
      method: 'manual',
    }
    : {
      exerciseId: picked.id,
      exerciseName: picked.name,
      equipment: picked.equipment || 'other',
      type: picked.type || 'weights',
      created: false,
      status: 'matched',
      method: 'manual',
    };
  if (next.exerciseId === row.exerciseId && next.exerciseName === row.exerciseName) return;
  try {
    await rebindStrongName({
      strongName: row.strongName,
      exerciseId: next.exerciseId,
      exerciseName: next.exerciseName,
      equipment: next.equipment,
      type: next.type,
    });
    const updated = rows.map((item) => (
      item.strongName === row.strongName ? { ...item, ...next, confidence: item.confidence } : item
    ));
    await setMeta('importPairings', updated);
    paintReview(box, updated);
  } catch (error) {
    reportError(error?.message || 'That pairing could not be saved.', 'Could not update the exercise');
  }
}

async function importFile(file, note, navigate, review) {
  if (!file) return;
  if (file.size > IMPORT_MAX_BYTES) {
    setImportNote(note, importLimitMessage({ bytes: file.size }), 'bad');
    return;
  }
  setImportNote(note, 'Reading the file…', '');
  try {
    const parsed = await parseStrongCsv(await file.text(), {
      weightUnit: displayUnit(current),
      distanceUnit: distancePreference(current),
      pause: () => new Promise((resolve) => { setTimeout(resolve, 0); }),
    });
    if (!parsed.ok) {
      setImportNote(note, parsed.error, 'bad');
      return;
    }
    const exerciseDoc = await getDoc(FILES.exercises);
    const all = exerciseDoc?.records || [];
    const exercises = withCatalog(all);
    const names = new Set();
    for (const session of parsed.sessions) {
      for (const set of session.sets || []) names.add(set.strongName);
    }
    const decisions = [...names].sort((a, b) => a.localeCompare(b)).map((name) => {
      const decision = pairingDecision(name, exercises);
      if (!decision.exerciseId) decision.exerciseId = crypto.randomUUID();
      return decision;
    });
    const ambiguous = decisions.filter((decision) => decision.status === 'ambiguous');
    if (ambiguous.length) {
      await setMeta('pendingImport', {
        sessions: parsed.sessions,
        decisions,
        restRowsSkipped: parsed.restRowsSkipped,
        warnings: parsed.warnings,
      });
      setImportNote(note, `${ambiguous.length} name${ambiguous.length === 1 ? '' : 's'} need a quick check before the import finishes.`, '');
      navigate('#/pair');
      return;
    }
    const binding = bindingFromDecisions(decisions);
    const count = await commitStrongImport({ parsedSessions: parsed.sessions, binding, exercises: all });
    const templateNames = await ensureStarterTemplates();
    const saved = mergePairings(await getMeta('importPairings'), decisions.map(pairingRecord));
    await setMeta('importPairings', saved);
    paintReview(review, saved);
    const imported = importNoteText(count, decisions.map(pairingRecord), parsed);
    const templateLine = templateNames.length ? ` Templates added: ${templateNames.join(', ')}.` : '';
    setImportNote(note, `${imported}${templateLine}`, parsed.warnings?.length ? '' : 'ok');
  } catch (error) {
    setImportNote(note, error.message || 'The import did not finish.', 'bad');
  }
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
    } catch (error) {
      reportError(error?.message || 'The CSV is on this phone. Google Drive did not get a copy.', 'Drive did not get the export');
    }
  }
  message.textContent = 'Exported a Strong CSV on this phone.';
}

async function syncNow(message) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    message.textContent = 'You are offline. Workouts stay on this phone until the network is back.';
    return;
  }
  message.textContent = 'Syncing…';
  await flush({ promptSignIn: true });
  message.textContent = await (await import('../sync.js')).statusText();
  await paintStatus();
}

async function runBackup(message) {
  try {
    const backup = await backupNow();
    message.textContent = `Backup saved on Google Drive as ${backup.name}.`;
  } catch (error) {
    reportError(error?.message || 'The backup did not finish.', 'Backup did not finish');
  }
}

async function showBackups(box, message) {
  clear(box);
  try {
    const weekly = await listWeeklyBackups().catch(() => []);
    const files = await listBackups();
    if (!weekly.length && !files.length) {
      box.append(h('p', { class: 'hint' }, 'No backups yet.'));
      return;
    }
    box.append(h('p', { class: 'hint' }, 'Restore merges the backup into this phone by id, so a newer set already here stays.'));
    for (const folder of weekly) {
      box.append(h('button', {
        type: 'button',
        class: 'btn ghost',
        onclick: () => previewWeekly(box, message, folder),
      }, `Weekly copy ${folder.name}`));
    }
    for (const file of files) {
      box.append(h('button', {
        type: 'button',
        class: 'btn ghost',
        onclick: async () => {
          try {
            await restoreBackup(file.id);
            message.textContent = `Restored ${file.name}.`;
          } catch (error) {
            reportError(error?.message || 'That backup could not be restored.', 'Restore did not finish');
          }
        },
      }, file.name));
    }
  } catch (error) {
    reportError(error?.message || 'Backups could not be listed.', 'Backups unavailable');
  }
}

async function previewWeekly(box, message, folder) {
  clear(box);
  try {
    const loaded = await loadWeeklyBackup(folder.id);
    const lines = loaded.preview.length
      ? loaded.preview.map((file) => `${file.key}: ${file.records} records, ${file.tombstones} deleted`)
      : ['That copy has no files.'];
    box.append(
      h('p', { class: 'hint' }, lines.join(' · ')),
      h('button', {
        type: 'button',
        class: 'btn primary',
        onclick: async () => {
          try {
            await restoreWeeklyBackup(loaded.files);
            message.textContent = `Merged the ${folder.name} copy. Newer records on this phone stayed.`;
          } catch (error) {
            reportError(error?.message || 'That copy could not be restored.', 'Restore did not finish');
          }
        },
      }, 'Merge this backup'),
      h('button', { type: 'button', class: 'btn ghost', onclick: () => showBackups(box, message) }, 'Back'),
    );
  } catch (error) {
    reportError(error?.message || 'That copy could not be previewed.', 'Backup unavailable');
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
              try {
                await restoreRevision(select.value, revision.id);
                message.textContent = 'Merged that Drive version into the phone copy.';
              } catch (error) {
                reportError(error?.message || 'That version could not be restored.', 'Restore did not finish');
              }
            },
          }, revision.modifiedTime || revision.id));
        }
      } catch (error) {
        reportError(error?.message || 'Earlier versions could not be loaded.', 'Earlier versions unavailable');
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
    reportError(error?.message || 'Delete did not finish. Nothing was removed.', 'Delete did not finish');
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
  try {
    await clearOwnerOnSignOut();
    await revokeToken();
    await clearAll();
    resetDriveCache();
    await seedIfEmpty({ sample: false });
    navigate('#/');
  } catch (error) {
    reportError(error?.message || 'Sign-out did not finish. The copy on this phone is still here.', 'Sign-out did not finish');
  }
}

async function doSignIn(message, root, navigate) {
  try {
    const ok = await signIn();
    if (!ok) {
      reportError('Google sign-in did not finish. Workouts stay on this phone.', 'Sign-in did not finish');
      return;
    }
    scheduleSync();
    render(root, { navigate });
  } catch (error) {
    reportError(error?.message || 'Google sign-in could not load.', 'Sign-in did not finish');
  }
}

export function destroy() {}
