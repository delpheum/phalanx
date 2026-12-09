import { getDoc, getMeta, setMeta } from '../db.js';
import { h } from '../dom.js';
import { commitStrongImport } from '../import-run.js';
import { suggestStandardName } from '../names.js';
import { FILES } from '../model.js';

export async function render(root, { navigate }) {
  const pending = await getMeta('pendingImport');
  if (!pending?.sessions?.length) {
    navigate('#/');
    return;
  }
  const exerciseDoc = await getDoc(FILES.exercises);
  const exercises = (exerciseDoc?.records || []).filter((exercise) => !exercise.deleted);
  const message = h('p', { class: 'live', 'aria-live': 'polite' });
  const rows = (pending.unknown || []).map((name) => {
    const suggestion = suggestStandardName(name);
    const select = h('select', { 'aria-label': `Match ${name}` },
      h('option', { value: '' }, 'Add as a new exercise'),
      exercises.map((exercise) => h('option', { value: exercise.id }, exercise.name)),
    );
    const input = h('input', { value: suggestion, 'aria-label': `Name for ${name}` });
    select.addEventListener('change', () => {
      input.disabled = select.value !== '';
    });
    return { name, select, input, box: h('section', { class: 'card' },
      h('h2', {}, name),
      h('label', { class: 'field' }, 'Pair with', select),
      h('label', { class: 'field' }, 'Name if this is new', input),
    ) };
  });

  root.replaceChildren(h('main', { class: 'screen' },
    h('header', { class: 'top' },
      h('button', { type: 'button', class: 'text-btn', onclick: () => navigate('#/') }, 'Back'),
      h('h1', {}, 'Pair exercises'),
    ),
    h('p', {}, 'These Strong names are not in Phalanx yet. Pair each one once. The choice is saved as another name for that exercise.'),
    pending.restRowsSkipped ? h('p', { class: 'hint' }, `Skipped ${pending.restRowsSkipped} rest-timer rows. Those are not sets.`) : null,
    ...(pending.warnings || []).map((warning) => h('p', { class: 'hint' }, warning)),
    message,
    rows.map((row) => row.box),
    h('button', {
      type: 'button',
      class: 'btn primary',
      onclick: async () => {
        const binding = { ...pending.binding };
        const nextExercises = exercises.map((exercise) => ({ ...exercise }));
        for (const row of rows) {
          if (row.select.value) {
            const exercise = nextExercises.find((item) => item.id === row.select.value);
            binding[row.name] = { exerciseId: exercise.id, exerciseName: exercise.name };
          } else {
            const exerciseName = row.input.value.trim() || row.name;
            const id = crypto.randomUUID();
            binding[row.name] = { exerciseId: id, exerciseName };
          }
        }
        try {
          const count = await commitStrongImport({
            parsedSessions: pending.sessions,
            binding,
            exercises: nextExercises,
          });
          await setMeta('flash', `Imported ${count} workout${count === 1 ? '' : 's'}.`);
          navigate('#/');
        } catch (error) {
          message.textContent = error.message || 'The import did not finish.';
        }
      },
    }, 'Save pairings'),
  ));
}

export function destroy() {}
