import { h } from './dom.js';

const EQUIPMENT_TEXT = {
  dumbbell: 'dumbbell db',
  barbell: 'barbell bb',
  cable: 'cable',
  machine: 'machine',
  bodyweight: 'bodyweight',
  kettlebell: 'kettlebell kb',
  band: 'band',
  assisted: 'assisted',
  smith: 'smith machine',
  plate: 'plate loaded',
  'ez-bar': 'ez-bar ez bar',
};

export function exerciseHaystack(exercise) {
  const equipment = EQUIPMENT_TEXT[exercise?.equipment] || exercise?.equipment || '';
  return [
    exercise?.name,
    ...(exercise?.aliases || []),
    equipment,
    exercise?.type,
    ...(exercise?.muscles || []),
  ].filter(Boolean).join(' ').toLowerCase();
}

export function exerciseMatchesQuery(exercise, query) {
  const text = String(query || '').trim().toLowerCase();
  if (!text) return true;
  const haystack = exerciseHaystack(exercise);
  return text.split(/\s+/).filter(Boolean).every((token) => haystack.includes(token));
}

export function exerciseDetail(exercise) {
  const equipment = exercise?.equipment && exercise.equipment !== 'other' && exercise.equipment !== 'none'
    ? exercise.equipment
    : '';
  const muscles = (exercise?.muscles || []).join(', ');
  return [equipment, muscles].filter(Boolean).join(' · ');
}

/** Completed sets feed both signals: more completions and a newer last use rank higher. */
export function usageFromSessions(sessions) {
  const usage = new Map();
  for (const session of sessions || []) {
    if (!session || session.deleted) continue;
    const at = String(session.startedAt || session.endedAt || '');
    for (const set of session.sets || []) {
      if (!set || set.deleted || set.skipped || !set.completedAt || !set.exerciseId) continue;
      const prev = usage.get(set.exerciseId) || { count: 0, lastAt: '' };
      prev.count += 1;
      if (at && at > prev.lastAt) prev.lastAt = at;
      usage.set(set.exerciseId, prev);
    }
  }
  return usage;
}

export function usageScore(entry, now = new Date()) {
  if (!entry?.count) return 0;
  const then = Date.parse(entry.lastAt || '');
  const days = Number.isFinite(then) ? Math.max(0, (now.getTime() - then) / 86400000) : 365;
  return entry.count * 0.15 + (1 / (1 + days));
}

function matchTier(exercise, query) {
  if (!query) return 0;
  const name = String(exercise?.name || '').toLowerCase();
  if (name.startsWith(query)) return 0;
  if (name.includes(query)) return 1;
  const equipment = String(exercise?.equipment || '').toLowerCase();
  const muscles = (exercise?.muscles || []).join(' ').toLowerCase();
  if (equipment.includes(query) || muscles.includes(query) || query.split(/\s+/).every((token) => equipment.includes(token) || muscles.includes(token))) {
    return 2;
  }
  return 3;
}

export function rankExercises(exercises, { query = '', usage = new Map(), now = new Date() } = {}) {
  const text = String(query || '').trim().toLowerCase();
  const rows = (exercises || []).filter((exercise) => exercise && !exercise.deleted && exerciseMatchesQuery(exercise, text));
  rows.sort((a, b) => {
    const tier = matchTier(a, text) - matchTier(b, text);
    if (tier) return tier;
    const score = usageScore(usage.get(b.id), now) - usageScore(usage.get(a.id), now);
    if (score) return score;
    return String(a.name || '').localeCompare(String(b.name || ''));
  });
  return rows;
}

export function openExercisePicker({
  root = null,
  exercises,
  title = 'Choose exercise',
  hint = 'Search by name, equipment, or muscle.',
  usage = new Map(),
  selectedId = '',
  allowCreate = false,
  createLabel = 'New exercise',
  now = new Date(),
}) {
  const host = typeof document !== 'undefined' ? document.body : root;
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const input = h('input', {
      type: 'search',
      placeholder: 'Type to filter',
      'aria-label': 'Search exercises',
      autocomplete: 'off',
      autocapitalize: 'off',
      enterkeyhint: 'search',
    });
    const count = h('p', { class: 'hint', 'aria-live': 'polite' });
    const list = h('ul', { class: 'pick-list' });
    const dialog = h('dialog', { class: 'sheet picker', 'aria-labelledby': 'exercise-picker-title' });
    const draw = () => {
      const matches = rankExercises(exercises, { query: input.value, usage, now });
      list.replaceChildren();
      count.textContent = matches.length === 1 ? '1 exercise' : `${matches.length} exercises`;
      if (!matches.length) {
        list.append(h('li', {}, h('p', { class: 'hint' }, 'No exercise matches that.')));
      }
      for (const exercise of matches) {
        const detail = exerciseDetail(exercise);
        const button = h('button', {
          type: 'button',
          class: 'pick-choice',
          'aria-current': exercise.id === selectedId ? 'true' : null,
          onclick: () => {
            finish(exercise);
            dialog.close();
          },
        }, exercise.name, detail ? h('small', {}, detail) : null);
        list.append(h('li', {}, button));
      }
    };
    input.addEventListener('input', draw);
    input.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter') return;
      const first = rankExercises(exercises, { query: input.value, usage, now })[0];
      if (!first) return;
      event.preventDefault();
      finish(first);
      dialog.close();
    });
    const create = allowCreate
      ? h('button', {
        type: 'button',
        class: 'btn ghost',
        onclick: () => {
          finish({ create: true });
          dialog.close();
        },
      }, createLabel)
      : null;
    dialog.append(
      h('h2', { id: 'exercise-picker-title' }, title),
      hint ? h('p', { class: 'hint' }, hint) : null,
      input,
      count,
      list,
      create,
      h('button', { type: 'button', class: 'btn ghost', onclick: () => dialog.close() }, 'Cancel'),
    );
    host.append(dialog);
    dialog.addEventListener('close', () => {
      dialog.remove();
      finish(null);
    }, { once: true });
    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      dialog.close();
    });
    draw();
    dialog.showModal();
    input.focus();
  });
}
