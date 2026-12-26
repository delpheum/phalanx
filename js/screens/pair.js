import { getDoc, getMeta, setMeta } from '../db.js';
import { reportError } from '../dialog.js';
import { h } from '../dom.js';
import { openExercisePicker } from '../exercise-pick.js';
import { commitStrongImport } from '../import-run.js';
import { hasClaim, importSaveKey } from '../once.js';
import { ensureStarterTemplates } from '../template-store.js';
import { bindingFromDecisions, customExerciseFromStrong, pairingDecision } from '../names.js';
import { withCatalog } from '../catalog.js';
import { FILES } from '../model.js';
import { paintScreen } from '../shell.js';

export async function render(root, { navigate }) {
  const pending = await getMeta('pendingImport');
  const sessions = pending?.sessions || [];
  if (!sessions.length) {
    navigate('#/settings');
    return;
  }
  const exerciseDoc = await getDoc(FILES.exercises);
  const all = exerciseDoc?.records || [];
  const exercises = withCatalog(all);
  let decisions = Array.isArray(pending.decisions) ? pending.decisions.map((decision) => ({ ...decision })) : null;
  if (!decisions) {
    const names = pending.unknown || [];
    decisions = names.map((name) => {
      const decision = pairingDecision(name, exercises);
      if (!decision.exerciseId) decision.exerciseId = crypto.randomUUID();
      return decision;
    });
  }
  for (const decision of decisions) {
    if (decision.status === 'ambiguous') decision.needsChoice = true;
    if (decision.needsChoice && !decision.catalogId && !decision.created) {
      decision.catalogId = decision.exerciseId;
      decision.catalogName = decision.exerciseName;
    }
  }
  const message = h('p', { class: 'hint', 'aria-live': 'polite' });

  function percent(decision) {
    return `${Math.round((Number(decision.confidence) || 0) * 100)}%`;
  }

  function chooseCatalog(decision, exercise) {
    decision.created = false;
    decision.status = 'matched';
    decision.exerciseId = exercise.id;
    decision.exerciseName = exercise.name;
    decision.equipment = exercise.equipment || 'other';
    decision.type = exercise.type || 'weights';
    decision.method = 'manual';
  }

  function chooseCustom(decision, name) {
    const custom = customExerciseFromStrong(decision.strongName);
    if (!decision.newId) decision.newId = crypto.randomUUID();
    decision.created = true;
    decision.status = 'create';
    decision.exerciseId = decision.newId;
    decision.exerciseName = (name || decision.strongName).trim() || decision.strongName;
    decision.equipment = custom.equipment;
    decision.type = custom.type;
    decision.method = 'create';
  }

  async function pick(decision) {
    const picked = await openExercisePicker({
      exercises,
      title: decision.strongName,
      hint: 'Best guess is already filled in. Pick another exercise, or keep this name as its own.',
      selectedId: decision.created ? '' : decision.exerciseId,
      allowCreate: true,
      createLabel: 'New exercise',
    });
    if (!picked) return;
    if (picked.create) chooseCustom(decision, decision.strongName);
    else chooseCatalog(decision, picked);
    paint();
  }

  function paint() {
    const ambiguous = decisions.filter((decision) => decision.needsChoice);
    const auto = decisions.filter((decision) => !decision.needsChoice);
    paintScreen(root, h('main', { class: 'screen' },
      h('header', { class: 'top' },
        h('button', { type: 'button', class: 'text-btn', onclick: () => navigate('#/settings') }, 'Back'),
        h('h1', {}, ambiguous.length ? 'Check exercises' : 'Import ready'),
      ),
      ambiguous.length
        ? h('p', {}, 'These names could match more than one exercise. The best guess is filled in.')
        : h('p', {}, 'Every name was paired automatically. Import when you are ready.'),
      pending.restRowsSkipped ? h('p', { class: 'hint' }, `Skipped ${pending.restRowsSkipped} rest-timer rows. Those are not sets.`) : null,
      ...(pending.warnings || []).map((warning) => h('p', { class: 'hint' }, warning)),
      message,
      ...ambiguous.map((decision) => h('section', { class: 'card' },
        h('h2', {}, decision.strongName),
        decision.created
          ? h('label', { class: 'field' }, 'Name for the new exercise', h('input', {
            value: decision.exerciseName,
            'aria-label': `Name for ${decision.strongName}`,
            onchange: (event) => {
              chooseCustom(decision, event.target.value);
            },
          }))
          : h('button', { type: 'button', class: 'pick-choice', onclick: () => pick(decision) },
            decision.exerciseName,
            h('small', {}, `${decision.method === 'manual' ? 'Selected' : 'Best guess'} · ${percent(decision)}`),
          ),
        h('button', {
          type: 'button',
          class: 'text-btn',
          onclick: () => {
            if (decision.created) {
              const guess = exercises.find((exercise) => exercise.id === decision.catalogId) || exercises.find((exercise) => exercise.name === decision.catalogName);
              if (guess) chooseCatalog(decision, guess);
              else pick(decision);
            } else {
              if (!decision.catalogId) {
                decision.catalogId = decision.exerciseId;
                decision.catalogName = decision.exerciseName;
              }
              chooseCustom(decision, decision.strongName);
            }
            paint();
          },
        }, decision.created ? 'Use the suggested exercise' : 'Use a new exercise instead'),
      )),
      auto.length ? h('section', { class: 'card' },
        h('h2', {}, 'Auto-paired'),
        h('p', { class: 'hint' }, 'You can change these now, or later in Settings.'),
        ...auto.map((decision) => h('div', { class: 'pair-row' },
          h('div', {},
            h('p', {}, decision.strongName),
            h('p', { class: 'hint' }, `${decision.created ? 'New exercise · ' : ''}${decision.exerciseName} · ${percent(decision)}`),
          ),
          h('button', { type: 'button', class: 'btn ghost', onclick: () => pick(decision) }, 'Change'),
        )),
      ) : null,
      h('div', { class: 'import-bar' },
        h('button', {
          type: 'button',
          class: 'btn primary',
          onclick: () => finish(),
        }, 'Import'),
      ),
    ), { navigate, screen: 'pair' });
  }

  let importing = false;
  async function finish() {
    const saveKey = importSaveKey(sessions);
    if (importing || hasClaim('import', saveKey)) return;
    importing = true;
    const button = root.querySelector('.import-bar .btn');
    if (button) button.disabled = true;
    const binding = bindingFromDecisions(decisions);
    try {
      const count = await commitStrongImport({
        parsedSessions: sessions,
        binding,
        exercises,
      });
      const saved = mergeStored(await getMeta('importPairings'), decisions);
      await setMeta('importPairings', saved);
      const created = decisions.filter((decision) => decision.created).length;
      const matched = decisions.length - created;
      const templateNames = await ensureStarterTemplates();
      const templateLine = templateNames.length ? ` Templates added: ${templateNames.join(', ')}.` : '';
      await setMeta('flash', `Imported ${count} workout${count === 1 ? '' : 's'}. Auto-paired ${matched} and added ${created} custom exercise${created === 1 ? '' : 's'}.${templateLine}`);
      navigate('#/');
    } catch (error) {
      if (button) button.disabled = false;
      importing = false;
      reportError(error?.message || 'The import did not finish.', 'Import did not finish');
    }
  }

  paint();
}

function mergeStored(existing, decisions) {
  const map = new Map((Array.isArray(existing) ? existing : []).map((row) => [row.strongName, row]));
  for (const decision of decisions) {
    const created = Boolean(decision.created);
    map.set(decision.strongName, {
      strongName: decision.strongName,
      status: created ? 'create' : 'matched',
      exerciseId: decision.exerciseId,
      exerciseName: decision.exerciseName || decision.strongName,
      equipment: decision.equipment || 'other',
      type: decision.type || 'weights',
      confidence: decision.confidence || 0,
      method: decision.method || (created ? 'create' : 'matched'),
      created,
    });
  }
  return [...map.values()].sort((a, b) => String(a.strongName).localeCompare(String(b.strongName)));
}

export function destroy() {}
