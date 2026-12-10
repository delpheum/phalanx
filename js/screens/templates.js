import { exerciseById, withCatalog } from '../catalog.js';
import { getDoc } from '../db.js';
import { ask, reportError } from '../dialog.js';
import { field, h } from '../dom.js';
import { openExercisePicker } from '../exercise-pick.js';
import { FILES } from '../model.js';
import { readTemplateRecords, saveTemplateRecords } from '../template-store.js';
import { formatDisplayDate } from '../time.js';
import {
  createTemplate,
  deleteTemplate,
  duplicateTemplate,
  exerciseSummary,
  moveExercise,
  renameTemplate,
  sortedTemplates,
  templateFromSession,
  templateName,
} from '../templates.js';

function restLabel(seconds) {
  const value = Number(seconds) || 0;
  return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, '0')}`;
}

export async function render(root, { navigate, params }) {
  const id = params?.get('id') || '';
  const records = await readTemplateRecords();
  const exerciseDoc = await getDoc(FILES.exercises);
  const exercises = withCatalog(exerciseDoc?.records || []);
  const names = exerciseById(exercises);
  if (id) {
    const template = records.find((item) => item.id === id && !item.deleted);
    if (!template) {
      navigate('#/templates');
      return;
    }
    renderEditor(root, { navigate, records, template, exercises, names });
    return;
  }
  const cards = sortedTemplates(records);
  root.replaceChildren(h('main', { class: 'screen' },
    h('header', { class: 'top' },
      h('button', { type: 'button', class: 'text-btn', onclick: () => navigate('#/') }, 'Back'),
      h('h1', {}, 'Templates'),
    ),
    h('button', {
      type: 'button',
      class: 'btn primary',
      onclick: async () => {
        const template = createTemplate({ uuid: () => crypto.randomUUID() });
        await saveTemplateRecords(records.concat(template));
        navigate(`#/templates?id=${template.id}`);
      },
    }, 'New template'),
    cards.length ? cards.map((template) => card(template, names, navigate, records)) : h('p', { class: 'hint' }, 'No templates yet.'),
    h('nav', { class: 'nav' },
      h('a', { href: '#/' }, 'Workout'),
      h('a', { href: '#/templates', 'aria-current': 'page' }, 'Templates'),
      h('a', { href: '#/settings' }, 'Settings'),
    ),
  ));
}

function card(template, names, navigate, records) {
  const list = exerciseSummary(template, (exerciseId) => names.get(exerciseId)?.name).slice(0, 4);
  const extra = (template.exercises || []).length - list.length;
  return h('section', { class: 'card template-card' },
    h('h2', {}, template.name),
    h('p', { class: 'hint' }, `${(template.exercises || []).length} exercises`),
    h('p', { class: 'template-meta' }, list.join(' · ') + (extra > 0 ? ` · +${extra}` : '')),
    h('p', { class: 'hint' }, template.lastUsedAt ? `Last used ${formatDisplayDate(template.lastUsedAt)}` : 'Not used yet'),
    h('div', { class: 'template-actions' },
      h('button', { type: 'button', class: 'btn primary', onclick: () => navigate(`#/workout?template=${template.id}`) }, 'Start'),
      h('button', { type: 'button', class: 'btn ghost', onclick: () => navigate(`#/templates?id=${template.id}`) }, 'Edit'),
      h('button', {
        type: 'button',
        class: 'btn ghost',
        onclick: async () => {
          const copy = duplicateTemplate(template, () => crypto.randomUUID());
          await saveTemplateRecords(records.concat(copy));
          navigate(`#/templates?id=${copy.id}`);
        },
      }, 'Duplicate'),
    ),
  );
}

function renderEditor(root, { navigate, records, template, exercises, names }) {
  let current = template;
  const nameInput = h('input', {
    value: current.name,
    'aria-label': 'Template name',
    autocomplete: 'off',
    onchange: async () => {
      await persist(renameTemplate(current, nameInput.value));
      nameInput.value = current.name;
    },
  });
  const list = h('div', { class: 'stack' });

  async function persist(next) {
    current = next;
    const recordsNext = records.map((item) => (item.id === current.id ? current : item));
    records.splice(0, records.length, ...recordsNext);
    await saveTemplateRecords(records);
  }

  function drawRows() {
    list.replaceChildren(...(current.exercises || []).map((item, index) => {
      const title = names.get(item.exerciseId)?.name || 'Exercise';
      return h('section', { class: 'card' },
        h('h2', {}, title),
        h('div', { class: 'template-actions' },
          h('button', {
            type: 'button',
            class: 'btn ghost',
            disabled: index === 0,
            onclick: async () => {
              await persist({ ...current, exercises: moveExercise(current.exercises, index, -1), edited: true });
              drawRows();
            },
          }, 'Move up'),
          h('button', {
            type: 'button',
            class: 'btn ghost',
            disabled: index === current.exercises.length - 1,
            onclick: async () => {
              await persist({ ...current, exercises: moveExercise(current.exercises, index, 1), edited: true });
              drawRows();
            },
          }, 'Move down'),
          h('button', {
            type: 'button',
            class: 'btn danger',
            onclick: async () => {
              const exercisesNext = current.exercises.filter((_, itemIndex) => itemIndex !== index);
              await persist({ ...current, exercises: exercisesNext, edited: true });
              drawRows();
            },
          }, 'Remove'),
        ),
        field('Sets', h('input', {
          inputmode: 'numeric',
          value: String(item.sets || 1),
          'aria-label': `Sets for ${title}`,
          onchange: async (event) => {
            const sets = Math.max(1, Math.round(Number(event.target.value) || 1));
            const exercisesNext = current.exercises.map((row, rowIndex) => (rowIndex === index ? { ...row, sets } : row));
            await persist({ ...current, exercises: exercisesNext, edited: true });
          },
        })),
        field('Target weight', h('input', {
          inputmode: 'decimal',
          value: item.targetWeight == null ? '' : String(item.targetWeight),
          'aria-label': `Target weight for ${title}`,
          onchange: async (event) => {
            const raw = event.target.value.trim();
            const targetWeight = raw === '' ? null : Number(raw);
            const exercisesNext = current.exercises.map((row, rowIndex) => (rowIndex === index ? { ...row, targetWeight } : row));
            await persist({ ...current, exercises: exercisesNext, edited: true });
          },
        })),
        field('Target reps', h('input', {
          inputmode: 'numeric',
          value: item.targetReps == null ? '' : String(item.targetReps),
          'aria-label': `Target reps for ${title}`,
          onchange: async (event) => {
            const raw = event.target.value.trim();
            const targetReps = raw === '' ? null : Math.round(Number(raw));
            const exercisesNext = current.exercises.map((row, rowIndex) => (rowIndex === index ? { ...row, targetReps } : row));
            await persist({ ...current, exercises: exercisesNext, edited: true });
          },
        })),
        field('Rest seconds', h('input', {
          inputmode: 'numeric',
          value: String(item.restSec || 90),
          'aria-label': `Rest for ${title}`,
          onchange: async (event) => {
            const restSec = Math.max(1, Math.round(Number(event.target.value) || 90));
            const exercisesNext = current.exercises.map((row, rowIndex) => (rowIndex === index ? { ...row, restSec } : row));
            await persist({ ...current, exercises: exercisesNext, edited: true });
          },
        })),
        field('Note', h('input', {
          value: item.notes || '',
          'aria-label': `Note for ${title}`,
          onchange: async (event) => {
            const notes = event.target.value;
            const exercisesNext = current.exercises.map((row, rowIndex) => (rowIndex === index ? { ...row, notes } : row));
            await persist({ ...current, exercises: exercisesNext, edited: true });
          },
        })),
        h('p', { class: 'hint' }, `Rest ${restLabel(item.restSec)}`),
      );
    }));
  }

  drawRows();
  root.replaceChildren(h('main', { class: 'screen' },
    h('header', { class: 'top' },
      h('button', { type: 'button', class: 'text-btn', onclick: () => navigate('#/templates') }, 'Back'),
      h('h1', {}, 'Edit template'),
    ),
    field('Name', nameInput),
    h('button', {
      type: 'button',
      class: 'btn ghost',
      onclick: async () => {
        await persist(renameTemplate(current, nameInput.value));
        nameInput.value = current.name;
      },
    }, 'Rename'),
    list,
    h('button', {
      type: 'button',
      class: 'btn primary',
      onclick: async () => {
        const picked = await openExercisePicker({
          exercises,
          title: 'Add exercise',
          hint: 'Search by name, equipment, or muscle.',
        });
        if (!picked || picked.create) return;
        const exercisesNext = (current.exercises || []).concat({
          exerciseId: picked.id,
          sets: 3,
          targetWeight: null,
          targetReps: null,
          unit: 'lb',
          restSec: picked.restSec || (picked.role === 'main' ? 150 : 90),
          notes: '',
        });
        await persist({ ...current, exercises: exercisesNext, edited: true });
        drawRows();
      },
    }, 'Add exercise'),
    h('button', {
      type: 'button',
      class: 'btn danger',
      onclick: async () => {
        const yes = await ask(root, {
          title: `Delete ${current.name}?`,
          text: 'The template is removed. Workouts you already logged stay.',
          confirmLabel: 'Delete template',
          danger: true,
        });
        if (!yes) return;
        await persist(deleteTemplate(current));
        navigate('#/templates');
      },
    }, 'Delete template'),
    h('p', { class: 'hint' }, templateName(current.name)),
  ));
}

export function destroy() {}

export async function saveSessionAsTemplate(session, name) {
  try {
    const records = await readTemplateRecords();
    const template = templateFromSession(session, { name, uuid: () => crypto.randomUUID() });
    await saveTemplateRecords(records.concat(template));
    return template;
  } catch (error) {
    reportError(error?.message || 'The template could not be saved.', 'Template was not saved');
    return null;
  }
}
