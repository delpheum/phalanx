import { getDoc, readSettings, saveRecordFile } from '../db.js';
import { field, h } from '../dom.js';
import { reportError } from '../dialog.js';
import { liveBodyweightEntries, makeBodyweightEntry, upsertBodyweightEntry } from '../bodyweight.js';
import { FILES } from '../model.js';
import { scheduleSync } from '../sync.js';
import { etDate, formatDisplayDate, nowIso } from '../time.js';
import { bodyWeightUnit, convertWeight, trimNum } from '../units.js';
import { paintScreen } from '../shell.js';

export async function render(root, { navigate }) {
  const [doc, settings] = await Promise.all([
    getDoc(FILES.bodyweight),
    readSettings(),
  ]);
  const unit = bodyWeightUnit(settings);
  const records = doc?.records || [];
  const entries = liveBodyweightEntries(records).slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const dateInput = h('input', { type: 'date', 'aria-label': 'Bodyweight date', value: etDate(new Date()) });
  const weightInput = h('input', {
    inputmode: 'decimal',
    autocomplete: 'off',
    'aria-label': `Bodyweight in ${unit}`,
    placeholder: unit,
  });
  const message = h('p', { class: 'live', 'aria-live': 'polite' });

  async function save() {
    const entry = makeBodyweightEntry({
      date: dateInput.value,
      weight: Number(String(weightInput.value).replace(',', '.')),
      unit,
      at: nowIso(),
    });
    if (!entry) {
      reportError('Enter a date and a bodyweight greater than zero.', 'Bodyweight was not saved');
      return;
    }
    const next = upsertBodyweightEntry(records, entry);
    await saveRecordFile(FILES.bodyweight, 'phalanx.core.bodyweight', next);
    const latest = liveBodyweightEntries(next).slice().sort((a, b) => String(a.date).localeCompare(String(b.date))).at(-1);
    if (latest) {
      await saveRecordFile(FILES.settings, 'phalanx.core.settings', [{
        ...settings,
        bodyWeight: latest.weight,
        bodyWeightUnit: latest.unit,
        updatedAt: nowIso(),
      }]);
    }
    scheduleSync();
    render(root, { navigate });
  }

  await paintScreen(root, h('main', { class: 'screen' },
    h('header', { class: 'top' },
      h('button', { type: 'button', class: 'text-btn', onclick: () => navigate('#/progress?tab=body') }, 'Back'),
      h('h1', {}, 'Bodyweight'),
      h('p', { class: 'hint' }, 'Log a dated bodyweight yourself. Phalanx never fills this in for you.'),
    ),
    h('section', { class: 'card' },
      h('h2', {}, 'Add entry'),
      field('Date', dateInput),
      field(`Weight (${unit})`, weightInput),
      h('button', { type: 'button', class: 'btn primary', onclick: save }, 'Save bodyweight'),
      message,
    ),
    h('section', {},
      h('h2', { class: 'section-title' }, 'Log'),
      entries.length ? h('ul', { class: 'list' }, entries.map((entry) => h('li', { class: 'list-btn' },
        h('span', {}, formatDisplayDate(`${entry.date}T12:00:00-05:00`)),
        h('span', { class: 'hint' }, `${trimNum(convertWeight(entry.weight, entry.unit || 'lb', unit))} ${unit}`),
      ))) : h('p', { class: 'hint' }, 'No bodyweight entries yet.'),
    ),
    settings.bodyWeight != null && !entries.length
      ? h('p', { class: 'hint' }, 'A body weight saved in Settings is still used for volume until you add a dated entry.')
      : null,
  ), { navigate, screen: 'bodyweight' });
}

export function destroy() {}
