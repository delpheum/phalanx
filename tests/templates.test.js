import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { EXERCISES } from '../js/catalog.js';
import { fileMarker, remoteChanged, storedDriveMarker } from '../js/drive-fields.js';
import { toPhalanxSessions } from '../js/import-strong.js';
import { mergeDocs } from '../js/merge.js';
import { envelope, FILES, seedDocuments, defaultSettings } from '../js/model.js';
import { matchExercise } from '../js/names.js';
import { parseStrongCsv } from '../js/strong-csv.js';
import { isLiveKey } from '../js/sync.js';
import { templatesRedirect } from '../js/screens/templates.js';
import {
  EMPTY_WORKOUT_LABEL,
  buildSessionFromTemplate,
  createTemplate,
  deleteTemplate,
  duplicateTemplate,
  formatRestClock,
  moveExercise,
  parseRestClock,
  renameTemplate,
  templateRestSec,
  startPickerItems,
  starterTemplates,
  templateDiffers,
  templateFromWorkoutEdits,
  visibleTemplates,
  TEMPLATES_FORMAT,
} from '../js/templates.js';

const uuid = (() => {
  let n = 0;
  return () => `tpl-${n += 1}`;
})();

async function strongSessions(file = 'strong-current.csv') {
  const parsed = await parseStrongCsv(readFileSync(new URL(`./fixtures/${file}`, import.meta.url), 'utf8'));
  assert.equal(parsed.ok, true, parsed.error);
  const binding = {};
  for (const session of parsed.sessions) {
    for (const set of session.sets) {
      const found = matchExercise(set.strongName, EXERCISES);
      assert.ok(found, set.strongName);
      binding[set.strongName] = { exerciseId: found.id, exerciseName: found.name };
    }
  }
  let n = 0;
  return toPhalanxSessions({
    parsedSessions: parsed.sessions,
    binding,
    existingSessions: [],
    uuid: () => `set-${n += 1}`,
    at: new Date('2026-12-09T17:00:00Z'),
  });
}

test('the start picker lists templates and an empty workout', () => {
  const older = createTemplate({ name: 'Legs', uuid, at: new Date('2026-01-01T00:00:00Z') });
  const recent = { ...createTemplate({ name: 'Push', uuid, at: new Date('2026-01-02T00:00:00Z') }), lastUsedAt: '2026-06-01T00:00:00.000Z' };
  const hidden = deleteTemplate(createTemplate({ name: 'Gone', uuid }));
  const items = startPickerItems([older, recent, hidden]);
  assert.deepEqual(items.map((item) => item.label), [EMPTY_WORKOUT_LABEL, 'Push', 'Legs']);
  assert.equal(items[0].kind, 'empty');
  assert.equal(items[1].id, recent.id);
  assert.equal(visibleTemplates([hidden]).length, 0);
  const workout = readFileSync(new URL('../js/screens/workout.js', import.meta.url), 'utf8');
  const settings = readFileSync(new URL('../js/screens/settings.js', import.meta.url), 'utf8');
  const home = readFileSync(new URL('../js/screens/home.js', import.meta.url), 'utf8');
  const picker = readFileSync(new URL('../js/screens/templates.js', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../css/app.css', import.meta.url), 'utf8');
  assert.match(workout, /renderTemplatePicker/);
  assert.match(picker, /Empty workout/);
  assert.match(picker, /New template/);
  assert.match(picker, /'Edit'/);
  assert.match(picker, /'Rename'/);
  assert.match(picker, /'Duplicate'/);
  assert.match(picker, /'Delete'/);
  assert.match(picker, /template-menu/);
  assert.match(css, /\.template-menu\s*\{[^}]*min-height:\s*48px/);
  assert.match(css, /\.template-menu\s*\{[^}]*min-width:\s*48px/);
  assert.equal(templatesRedirect(new URLSearchParams('')), '#/train?tab=templates');
  assert.equal(templatesRedirect(new URLSearchParams('id=abc')), '');
  const shell = readFileSync(new URL('../js/shell.js', import.meta.url), 'utf8');
  const train = readFileSync(new URL('../js/screens/train.js', import.meta.url), 'utf8');
  assert.doesNotMatch(home, /#\/templates|'Templates'/);
  assert.doesNotMatch(settings, /#\/templates/);
  assert.match(home, /'Today'/);
  assert.doesNotMatch(home, /class: 'nav'/);
  assert.doesNotMatch(settings, /class: 'nav'/);
  assert.match(shell, /'Train'/);
  assert.match(shell, /'Fuel'/);
  assert.match(shell, /'Settings'/);
  assert.match(train, /'Templates'/);
  assert.match(workout, /Save as template/);
  assert.match(workout, /Update template/);
  assert.match(workout, /Keep template as is/);
  assert.match(workout, /settings\.askUpdateTemplate !== false/);
  assert.match(settings, /Ask to update template/);
});

test('templates can be created, renamed, reordered, duplicated, and deleted', () => {
  const created = createTemplate({ name: '   ', uuid });
  assert.equal(created.name, 'New template');
  assert.equal(created.edited, true);
  const renamed = renameTemplate(created, 'Upper');
  assert.equal(renamed.name, 'Upper');
  assert.equal(renamed.edited, true);
  const generated = { ...created, name: 'Holiday Pump', edited: false, generated: true, source: 'strong' };
  assert.equal(renameTemplate(generated, 'Pump').edited, true);
  const exercises = [
    { exerciseId: 'a', sets: 3, targetWeight: 100, targetReps: 5, unit: 'lb', restSec: 150, notes: '' },
    { exerciseId: 'b', sets: 2, targetWeight: 40, targetReps: 10, unit: 'lb', restSec: 90, notes: 'slow' },
  ];
  const moved = moveExercise(exercises, 1, -1);
  assert.deepEqual(moved.map((item) => item.exerciseId), ['b', 'a']);
  const copy = duplicateTemplate({ ...renamed, exercises }, uuid);
  assert.equal(copy.name, 'Upper copy');
  assert.notEqual(copy.id, renamed.id);
  assert.equal(copy.exercises[0].exerciseId, 'a');
  assert.equal(deleteTemplate(copy).deleted, true);
});

test('a changed workout can update its template, and an unchanged one does not ask', () => {
  const template = createTemplate({
    name: 'Push',
    uuid,
    exercises: [
      { exerciseId: 'bench', sets: 2, targetWeight: 50, targetReps: 8, unit: 'lb', restSec: 120, notes: '' },
    ],
  });
  const session = buildSessionFromTemplate({ template, uuid, at: new Date('2026-12-09T12:00:00Z') });
  session.sets[0].weight = 50;
  session.sets[0].reps = 8;
  session.sets[1].weight = 50;
  session.sets[1].reps = 8;
  assert.equal(templateDiffers(template, session), false);
  session.sets[1].weight = 55;
  assert.equal(templateDiffers(template, session), true);
  session.sets.push({ ...session.sets[1], id: 'extra', exerciseId: 'row', setKind: 'work', order: 3, weight: 40, reps: 10 });
  assert.equal(templateDiffers(template, session), true);
  const updated = templateFromWorkoutEdits(template, session);
  assert.equal(updated.id, template.id);
  assert.equal(updated.name, 'Push');
  assert.equal(updated.edited, true);
  assert.equal(updated.exercises.length, 2);
  assert.equal(updated.exercises[0].targetWeight, 55);
  assert.equal(updated.exercises[0].exerciseId, 'bench');
  const warmupOnly = {
    ...session,
    sets: [{ ...session.sets[0], setKind: 'warmup', weight: 20, reps: 12, exerciseId: 'bench' }],
  };
  assert.equal(templateDiffers({ ...template, exercises: [] }, warmupOnly), false);
});

test('starter templates come from the latest Strong session and skip an existing name', async () => {
  const sessions = await strongSessions();
  const names = [...new Set(sessions.map((session) => session.name))].sort();
  assert.deepEqual(names, ['Easy Day', 'Holiday Pump', 'Offset Check']);
  const created = starterTemplates({ sessions, existing: [], uuid, at: new Date('2026-12-10T00:00:00Z') });
  assert.deepEqual(created.map((template) => template.name), ['Easy Day', 'Holiday Pump', 'Offset Check']);
  const holiday = sessions.find((session) => session.name === 'Holiday Pump');
  const inclineId = holiday.sets.find((set) => set.strongName.startsWith('Incline')).exerciseId;
  const flyId = holiday.sets.find((set) => set.strongName.startsWith('Chest')).exerciseId;
  const pump = created.find((template) => template.name === 'Holiday Pump');
  assert.equal(pump.edited, false);
  assert.equal(pump.generated, true);
  assert.equal(pump.source, 'strong');
  assert.deepEqual(pump.exercises.map((item) => item.exerciseId), [inclineId, flyId]);
  assert.equal(pump.exercises[0].sets, 2);
  assert.equal(pump.exercises[0].targetWeight, 50);
  assert.equal(pump.exercises[0].targetReps, 6);
  assert.equal(pump.exercises[0].restSec, 120);
  assert.ok(pump.exercises.every((item) => item.exerciseId && !item.name && !item.strongName));
  const offset = created.find((template) => template.name === 'Offset Check');
  assert.equal(offset.exercises.length, 1);
  assert.equal(offset.exercises[0].sets, 1);
  assert.equal(offset.exercises[0].targetWeight, 22);
  assert.equal(offset.exercises[0].targetReps, 10);
  const kept = createTemplate({
    name: 'Holiday Pump',
    uuid,
    exercises: [{ exerciseId: 'custom-keep', sets: 9, targetWeight: 1, targetReps: 1, unit: 'lb', restSec: 90, notes: '' }],
  });
  const again = starterTemplates({ sessions, existing: [kept], uuid });
  assert.equal(again.some((template) => template.name === 'Holiday Pump'), false);
  assert.equal(kept.exercises[0].exerciseId, 'custom-keep');
  assert.equal(kept.exercises[0].sets, 9);
});

test('templates.json merges by id and uses the drive version marker', () => {
  assert.equal(FILES.templates, 'exercise/templates.json');
  assert.equal(isLiveKey(FILES.templates), true);
  const seeded = seedDocuments()[FILES.templates];
  assert.equal(seeded.format, TEMPLATES_FORMAT);
  assert.equal(seeded.version, 1);
  assert.equal(seeded.records[0].name, 'Full Body');
  assert.ok(seeded.records[0].exercises.every((item) => typeof item.exerciseId === 'string' && item.exerciseId));
  const local = envelope(TEMPLATES_FORMAT, [{
    id: 'local-only',
    updatedAt: '2026-01-01T00:00:00.000Z',
    name: 'Local',
    exercises: [{ exerciseId: 'ex-1', sets: 3 }],
  }], '2026-01-01T00:00:00.000Z');
  const remote = envelope(TEMPLATES_FORMAT, [{
    id: 'remote-only',
    updatedAt: '2026-02-01T00:00:00.000Z',
    name: 'Remote',
    exercises: [{ exerciseId: 'ex-2', sets: 1 }],
  }], '2026-02-01T00:00:00.000Z');
  const merged = mergeDocs(local, remote).doc;
  assert.deepEqual(merged.records.map((record) => record.id).sort(), ['local-only', 'remote-only']);
  assert.equal(merged.version, 1);
  const marker = fileMarker({ version: '42', modifiedTime: 'nope' });
  assert.equal(marker, 'v:42');
  assert.equal(remoteChanged('', { version: '42' }), true);
  assert.equal(remoteChanged(marker, { version: '42' }), false);
  assert.equal(remoteChanged(marker, { version: '43' }), true);
  assert.equal(storedDriveMarker({ etag: '"legacy"', driveVersion: marker }), marker);
  assert.equal(storedDriveMarker({ etag: '"legacy"' }), '');
  assert.equal(defaultSettings().askUpdateTemplate, true);
  const session = buildSessionFromTemplate({ template: seeded.records[0], uuid });
  assert.equal(session.templateId, seeded.records[0].id);
  assert.equal(session.sets[0].weight, null);
  assert.equal(session.sets[0].targetWeight, seeded.records[0].exercises[0].targetWeight);
  assert.equal(session.sets[0].restSec, seeded.records[0].exercises[0].restSec);
});

test('a template rest time is copied onto a started workout, and old records stay readable', () => {
  assert.equal(parseRestClock('2:30'), 150);
  assert.equal(parseRestClock('90'), 90);
  assert.equal(parseRestClock('nope', 120), 120);
  assert.equal(formatRestClock(150), '2:30');
  assert.equal(templateRestSec({ restSec: 120 }), 120);
  assert.equal(templateRestSec({}), 90);
  const template = createTemplate({
    name: 'Push',
    uuid,
    exercises: [{ exerciseId: 'bench', sets: 1, targetWeight: 50, targetReps: 8, unit: 'lb', restSec: 120, notes: '' }],
  });
  const session = buildSessionFromTemplate({ template, uuid, at: new Date('2026-12-21T12:00:00Z') });
  assert.equal(session.sets[0].restSec, 120);
  const legacy = { exerciseId: 'bench', sets: 1 };
  assert.equal(templateRestSec(legacy), 90);
  assert.equal('restSec' in legacy, false);
  const started = buildSessionFromTemplate({
    template: { id: 'old', name: 'Old', exercises: [legacy] },
    uuid,
  });
  assert.equal(started.sets[0].restSec, 90);
  assert.equal('restSec' in legacy, false);
});
