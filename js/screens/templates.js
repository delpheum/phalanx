import { exerciseById, withCatalog } from '../catalog.js';
import { getDoc } from '../db.js';
import { ask, askText, chooseAction, reportError, tell } from '../dialog.js';
import { field, h } from '../dom.js';
import { openExercisePicker } from '../exercise-pick.js';
import { FILES } from '../model.js';
import { readTemplateRecords, saveTemplateRecords } from '../template-store.js';
import { formatDisplayDate } from '../time.js';
import { paintScreen } from '../shell.js';
import {
  createTemplate,
  deleteTemplate,
  duplicateTemplate,
  exerciseSummary,
  formatRestClock,
  moveExercise,
  parseRestClock,
  renameTemplate,
  sortedTemplates,
  templateFromSession,
  templateName,
  templateRestSec,
} from '../templates.js';

export const PICKER_HASH = '#/train?tab=templates';

export function templatesRedirect(params) {
  return params?.get('id') ? '' : PICKER_HASH;
}

export async function render(root, { navigate, params }) {
  const redirect = templatesRedirect(params);
  if (redirect) {
    navigate(redirect);
    return;
  }
  const id = params.get('id');
  const records = await readTemplateRecords();
  const exerciseDoc = await getDoc(FILES.exercises);
  const exercises = withCatalog(exerciseDoc?.records || []);
  const names = exerciseById(exercises);
  const template = records.find((item) => item.id === id && !item.deleted);
  if (!template) {
    navigate(PICKER_HASH);
    return;
  }
  renderEditor(root, { navigate, records, template, exercises, names });
}

export async function renderTemplatePicker(root, { navigate, inProgress = false, chrome = null }) {
  const records = await readTemplateRecords();
  const exerciseDoc = await getDoc(FILES.exercises);
  const names = exerciseById(withCatalog(exerciseDoc?.records || []));
  const templates = sortedTemplates(records);

  async function refresh() {
    await renderTemplatePicker(root, { navigate, inProgress, chrome });
  }

  async function blocked() {
    await tell(root, {
      title: 'A workout is in progress',
      text: 'Finish or cancel it before starting another.',
    });
  }

  async function openMenu(template) {
    const action = await chooseAction(root, {
      title: template.name,
      text: 'Edit, rename, duplicate, or delete this template.',
      actions: [
        { id: 'edit', label: 'Edit', primary: true },
        { id: 'rename', label: 'Rename' },
        { id: 'duplicate', label: 'Duplicate' },
        { id: 'delete', label: 'Delete' },
      ],
    });
    if (action === 'edit') {
      navigate(`#/templates?id=${template.id}`);
      return;
    }
    if (action === 'rename') {
      const typed = await askText(root, {
        title: 'Rename template',
        value: template.name,
        label: 'Name',
        confirmLabel: 'Rename',
      });
      if (typed == null) return;
      const next = renameTemplate(template, typed);
      await saveTemplateRecords(records.map((item) => (item.id === next.id ? next : item)));
      await refresh();
      return;
    }
    if (action === 'duplicate') {
      const copy = duplicateTemplate(template, () => crypto.randomUUID());
      await saveTemplateRecords(records.concat(copy));
      await refresh();
      return;
    }
    if (action === 'delete') {
      const yes = await ask(root, {
        title: `Delete ${template.name}?`,
        text: 'The template is removed. Workouts you already logged stay.',
        confirmLabel: 'Delete template',
        danger: true,
      });
      if (!yes) return;
      const next = deleteTemplate(template);
      await saveTemplateRecords(records.map((item) => (item.id === next.id ? next : item)));
      await refresh();
    }
  }

  await paintScreen(root, h('main', { class: 'screen' },
    ...(chrome || [
      h('header', { class: 'top' },
        h('button', { type: 'button', class: 'text-btn', onclick: () => navigate('#/train?tab=templates') }, 'Back'),
        h('h1', {}, 'Templates'),
      ),
    ]),
    h('p', { class: 'hint' }, 'Choose a template or start with no exercises.'),
    h('button', {
      type: 'button',
      class: 'btn primary',
      onclick: async () => {
        if (inProgress) {
          await blocked();
          return;
        }
        navigate('#/workout?empty=1');
      },
    }, 'Empty workout'),
    h('button', {
      type: 'button',
      class: 'btn ghost',
      onclick: async () => {
        const template = createTemplate({ uuid: () => crypto.randomUUID() });
        await saveTemplateRecords(records.concat(template));
        navigate(`#/templates?id=${template.id}`);
      },
    }, 'New template'),
    templates.map((template) => {
      const list = exerciseSummary(template, (exerciseId) => names.get(exerciseId)?.name).slice(0, 4);
      const extra = (template.exercises || []).length - list.length;
      return h('section', { class: 'card template-card' },
        h('h2', {}, template.name),
        h('p', { class: 'hint' }, `${(template.exercises || []).length} exercises`),
        h('p', { class: 'template-meta' }, list.join(' · ') + (extra > 0 ? ` · +${extra}` : '')),
        h('p', { class: 'hint' }, template.lastUsedAt ? `Last used ${formatDisplayDate(template.lastUsedAt)}` : 'Not used yet'),
        h('div', { class: 'template-row-actions' },
          h('button', {
            type: 'button',
            class: 'btn primary start',
            onclick: async () => {
              if (inProgress) {
                await blocked();
                return;
              }
              navigate(`#/workout?template=${template.id}`);
            },
          }, 'Start'),
          h('button', {
            type: 'button',
            class: 'btn ghost template-menu',
            'aria-label': `Actions for ${template.name}`,
            onclick: () => openMenu(template),
          }, 'More'),
        ),
      );
    }),
  ), { navigate, screen: 'templates' });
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
        field('Default rest', h('input', {
          inputmode: 'text',
          value: formatRestClock(templateRestSec(item)),
          'aria-label': `Default rest for ${title}`,
          'data-rest-default': '1',
          onchange: async (event) => {
            const restSec = parseRestClock(event.target.value, templateRestSec(item));
            event.target.value = formatRestClock(restSec);
            const exercisesNext = current.exercises.map((row, rowIndex) => (rowIndex === index ? { ...row, restSec } : row));
            await persist({ ...current, exercises: exercisesNext, edited: true });
            drawRows();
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
        h('p', { class: 'hint' }, `Workouts from this template rest ${formatRestClock(templateRestSec(item))} after a set.`),
      );
    }));
  }

  drawRows();
  paintScreen(root, h('main', { class: 'screen' },
    h('header', { class: 'top' },
      h('button', { type: 'button', class: 'text-btn', onclick: () => navigate(PICKER_HASH) }, 'Back'),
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
    h('button', { type: 'button', class: 'btn primary', onclick: () => navigate(PICKER_HASH) }, 'Done'),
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
        navigate(PICKER_HASH);
      },
    }, 'Delete template'),
    h('p', { class: 'hint' }, templateName(current.name)),
  ), { navigate, screen: 'templates' });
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
