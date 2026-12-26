import { getDoc, readSettings, saveRecordFile } from '../db.js';
import { field, h } from '../dom.js';
import { reportError } from '../dialog.js';
import { FILES } from '../model.js';
import {
  STAPLES,
  dayTotals,
  foodOnDate,
  makeFoodEntry,
  nutritionTargets,
  progressRatio,
} from '../nutrition.js';
import { paintStatus, scheduleSync } from '../sync.js';
import { paintScreen } from '../shell.js';
import { etDate, nowIso } from '../time.js';

/** @param {HTMLElement} root @param {{ params?: URLSearchParams, navigate?: Function }} [ctx] */
export async function render(root, { params, navigate } = {}) {
  const [settings, doc] = await Promise.all([
    readSettings(),
    getDoc(FILES.nutritionLog),
  ]);
  const today = etDate(new Date());
  const records = doc?.records || [];
  const meals = foodOnDate(records, today);
  const totals = dayTotals(records, today);
  const targets = nutritionTargets(settings);
  const focusLog = params?.get('log') === '1';

  const nameInput = h('input', { autocomplete: 'off', 'aria-label': 'Food name', placeholder: 'Food' });
  const calInput = h('input', { inputmode: 'decimal', autocomplete: 'off', 'aria-label': 'Calories', placeholder: 'kcal' });
  const proteinInput = h('input', { inputmode: 'decimal', autocomplete: 'off', 'aria-label': 'Protein grams', placeholder: 'g' });
  const carbInput = h('input', { inputmode: 'decimal', autocomplete: 'off', 'aria-label': 'Carb grams', placeholder: 'g' });
  const fatInput = h('input', { inputmode: 'decimal', autocomplete: 'off', 'aria-label': 'Fat grams', placeholder: 'g' });

  async function saveRecords(next) {
    await saveRecordFile(FILES.nutritionLog, 'phalanx.nutrition.log', next);
    scheduleSync();
    render(root, { params, navigate });
  }

  async function addFood(partial) {
    const entry = makeFoodEntry({ ...partial, date: today, at: nowIso() });
    if (!entry) {
      reportError('Enter a food name.', 'Food was not saved');
      return;
    }
    await saveRecords(records.concat(entry));
  }

  async function removeFood(item) {
    await saveRecords(records.map((record) => (
      record.id === item.id ? { ...record, deleted: true, updatedAt: nowIso() } : record
    )));
  }

  async function saveTargets() {
    const calorieTarget = Number(/** @type {HTMLInputElement | null} */ (root.querySelector('[data-target="calories"]'))?.value);
    const proteinTarget = Number(/** @type {HTMLInputElement | null} */ (root.querySelector('[data-target="protein"]'))?.value);
    const carbTarget = Number(/** @type {HTMLInputElement | null} */ (root.querySelector('[data-target="carbs"]'))?.value);
    const fatTarget = Number(/** @type {HTMLInputElement | null} */ (root.querySelector('[data-target="fat"]'))?.value);
    if (!(calorieTarget > 0) || !(proteinTarget > 0) || !(carbTarget > 0) || !(fatTarget > 0)) {
      reportError('Enter targets greater than zero.', 'Targets were not saved');
      return;
    }
    await saveRecordFile(FILES.settings, 'phalanx.core.settings', [{
      ...settings,
      calorieTarget,
      proteinTarget,
      carbTarget,
      fatTarget,
      updatedAt: nowIso(),
    }]);
    scheduleSync();
    render(root, { params, navigate });
  }

  await paintScreen(root, h('main', { class: 'screen' },
    h('header', { class: 'top' },
      h('p', { class: 'eyebrow' }, 'Phalanx'),
      h('h1', {}, 'Fuel'),
      h('p', { class: 'hint', 'data-sync': '1' }, 'Saved on this phone.'),
    ),
    h('section', { class: 'card' },
      h('h2', {}, 'Today'),
      meter('Calories', totals.calories, targets.calories, ''),
      meter('Protein', totals.protein, targets.protein, 'g'),
      meter('Carbs', totals.carbs, targets.carbs, 'g'),
      meter('Fat', totals.fat, targets.fat, 'g'),
    ),
    h('section', { class: 'card' },
      h('h2', {}, 'Quick add'),
      h('div', { class: 'staple-grid' }, STAPLES.map((staple) => h('button', {
        type: 'button',
        class: 'btn ghost staple-btn',
        onclick: () => addFood(staple),
      }, staple.name))),
    ),
    h('section', { class: 'card', id: 'log-food' },
      h('h2', {}, 'Log Food'),
      field('Food', nameInput),
      h('div', { class: 'macro-row' },
        field('Calories', calInput),
        field('Protein', proteinInput),
        field('Carbs', carbInput),
        field('Fat', fatInput),
      ),
      h('button', {
        type: 'button',
        class: 'btn primary',
        onclick: () => addFood({
          name: nameInput.value,
          calories: calInput.value,
          protein: proteinInput.value,
          carbs: carbInput.value,
          fat: fatInput.value,
        }),
      }, 'Log Food'),
    ),
    h('section', {},
      h('h2', { class: 'section-title' }, 'Today\'s meals'),
      meals.length ? h('ul', { class: 'list' }, meals.map((item) => h('li', {}, h('div', { class: 'list-btn' },
        h('span', {}, item.name),
        h('span', { class: 'hint' }, `${Math.round(item.calories)} kcal · ${Math.round(item.protein)}g protein`),
        h('button', { type: 'button', class: 'text-btn', onclick: () => removeFood(item) }, 'Remove'),
      )))) : h('p', { class: 'hint' }, 'Nothing logged yet today.'),
    ),
    h('section', { class: 'card' },
      h('h2', {}, 'Daily targets'),
      h('div', { class: 'macro-row' },
        field('Calories', h('input', { 'data-target': 'calories', inputmode: 'numeric', value: String(targets.calories), 'aria-label': 'Calorie target' })),
        field('Protein', h('input', { 'data-target': 'protein', inputmode: 'numeric', value: String(targets.protein), 'aria-label': 'Protein target' })),
        field('Carbs', h('input', { 'data-target': 'carbs', inputmode: 'numeric', value: String(targets.carbs), 'aria-label': 'Carb target' })),
        field('Fat', h('input', { 'data-target': 'fat', inputmode: 'numeric', value: String(targets.fat), 'aria-label': 'Fat target' })),
      ),
      h('button', { type: 'button', class: 'btn ghost', onclick: saveTargets }, 'Save targets'),
    ),
  ), { navigate, screen: 'fuel' });
  paintStatus();
  if (focusLog) nameInput.focus();
}

function meter(label, value, target, unit) {
  const ratio = progressRatio(value, target);
  return h('div', { class: 'meter' },
    h('div', { class: 'meter-head' },
      h('span', {}, label),
      h('span', { class: 'hint' }, `${Math.round(value)} / ${Math.round(target)}${unit}`),
    ),
    h('progress', {
      class: 'meter-track',
      max: '100',
      value: String(Math.round(ratio * 100)),
      'aria-label': label,
    }),
  );
}

export function destroy() {}
