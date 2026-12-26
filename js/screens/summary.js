import { getMeta, listDocs } from '../db.js';
import { h } from '../dom.js';
import { exerciseById } from '../catalog.js';
import { getDoc } from '../db.js';
import { askText, tell } from '../dialog.js';
import { resolveWorkoutBodyweight } from '../bodyweight.js';
import { collectSessions, FILES } from '../model.js';
import { saveSessionAsTemplate } from './templates.js';
import { isBodyweightExercise, totalWeightMoved } from '../load.js';
import { volumeCard } from '../volume-view.js';
import { estimate1RM } from '../onerm.js';
import { formatDisplayDate, formatDisplayTime, formatDuration } from '../time.js';
import { displayUnit } from '../units.js';
import { readSettings } from '../db.js';
import { paintScreen } from '../shell.js';

export async function render(root, { navigate, params }) {
  const id = params.get('id');
  const [docs, samples, exerciseDoc, settings, bodyDoc] = await Promise.all([
    listDocs(),
    getMeta('sampleSessions'),
    getDoc(FILES.exercises),
    readSettings(),
    getDoc(FILES.bodyweight),
  ]);
  const session = [...collectSessions(docs), ...(samples || [])].find((item) => item && item.id === id);
  if (!session) {
    await paintScreen(root, h('main', { class: 'screen' },
      h('p', {}, 'That workout is not on this phone.'),
      h('button', { type: 'button', class: 'btn ghost', onclick: () => navigate('#/') }, 'Back'),
    ), { navigate, screen: 'summary' });
    return;
  }
  const byId = exerciseById(exerciseDoc?.records || []);
  const mode = settings.timeFormat || '12';
  const done = (session.sets || []).filter((set) => set.completedAt && !set.deleted && !set.skipped);
  const groups = [];
  for (const set of done) {
    let group = groups.find((item) => item.id === set.exerciseId && item.notes === (set.notes || ''));
    if (!group) {
      group = { id: set.exerciseId, name: byId.get(set.exerciseId)?.name || set.exerciseName || set.strongName || 'Exercise', notes: set.notes || '', sets: [] };
      groups.push(group);
    }
    group.sets.push(set);
  }
  const bodyweight = resolveWorkoutBodyweight({
    records: bodyDoc?.records || [],
    workoutDate: session.date || String(session.startedAt || '').slice(0, 10),
    settings,
  });
  const moved = totalWeightMoved(session.sets, {
    unit: displayUnit(settings),
    exerciseFor: (id) => byId.get(id),
    bodyweight,
  });
  await paintScreen(root, h('main', { class: 'screen' },
    h('header', { class: 'top' },
      h('button', { type: 'button', class: 'text-btn', onclick: () => navigate('#/train?tab=history') }, 'Back'),
      h('h1', {}, session.name || 'Workout'),
      h('p', { class: 'hint' }, `${formatDisplayDate(session.startedAt)} · ${formatDisplayTime(session.startedAt, mode)} · ${formatDuration(session.durationSec) || 'In progress'}`),
    ),
    session.sample ? h('p', { class: 'banner' }, 'Sample workout. It stays on this phone and is not copied to Google Drive.') : null,
    h('section', { class: 'card' },
      h('p', { class: 'stat' }, String(done.length)),
      h('p', { class: 'hint' }, 'sets checked'),
    ),
    volumeCard(moved),
    h('button', {
      type: 'button',
      class: 'btn ghost',
      onclick: async () => {
        const typed = await askText(root, {
          title: 'Save as template',
          value: session.name || 'New template',
          label: 'Template name',
        });
        if (typed == null) return;
        const saved = await saveSessionAsTemplate(session, typed);
        if (saved) await tell(root, { title: 'Template saved', text: saved.name });
      },
    }, 'Save as template'),
    groups.map((group) => h('section', { class: 'card' },
      h('h2', {}, group.name),
      group.notes ? h('p', { class: 'hint' }, group.notes) : null,
      h('ul', { class: 'plain' }, group.sets.map((set) => h('li', {}, setLine(set, settings, byId.get(group.id))))),
    )),
  ), { navigate, screen: 'summary' });
}

function setLine(set, settings, exercise) {
  const bits = [];
  const label = set.setKind === 'warmup' ? 'W' : set.setKind === 'drop' ? 'D' : set.setKind === 'failure' ? 'F' : set.setNumber;
  if (label) bits.push(String(label));
  if (set.weight != null) bits.push(`${set.weight} ${set.weightUnit || 'lb'}`);
  if (set.reps != null) bits.push(`${set.reps} reps`);
  if (!isBodyweightExercise(exercise) && set.weight != null && set.reps > 0) {
    const est = estimate1RM(set.weight, set.reps, settings?.oneRm || 'epley');
    if (est) bits.push(`1RM ${Math.round(est)} ${set.weightUnit || displayUnit(settings)}`);
  }
  if (set.distance != null) bits.push(`${set.distance} ${set.distanceUnit || ''}`.trim());
  if (set.seconds != null) bits.push(`${set.seconds}s`);
  return bits.join(' · ');
}

export function destroy() {}
