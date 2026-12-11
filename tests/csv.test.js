import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { EXERCISES } from '../js/catalog.js';
import { toPhalanxSessions } from '../js/import-strong.js';
import { matchExercise, suggestStandardName, toStrongExerciseName } from '../js/names.js';
import { parseStrongCsv, sessionsToStrongCsv, STRONG_CURRENT_HEADER, STRONG_HEADER } from '../js/strong-csv.js';

const read = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');

function asLogged(sessions) {
  return sessions.map((session) => ({
    ...session,
    sample: false,
    deleted: false,
    sets: session.sets.map((set) => ({
      ...set,
      completedAt: session.startedAt,
      exerciseName: set.strongName,
    })),
  }));
}

function comparable(sessions) {
  return sessions.map((session) => ({
    name: session.name,
    startedAt: session.startedAt,
    durationSec: session.durationSec,
    notes: session.notes,
    sets: session.sets.map((set) => ({
      strongName: set.strongName,
      setKind: set.setKind,
      setNumber: set.setNumber,
      weight: set.weight,
      reps: set.reps,
      distance: set.distance,
      seconds: set.seconds,
      notes: set.notes,
      rpe: set.rpe,
    })),
  }));
}

test('text fields that look like formulas are quoted with a leading apostrophe, and a negative weight stays numeric', () => {
  const startedAt = '2026-12-07T06:10:00-05:00';
  const set = (extra) => ({
    setKind: 'work',
    setNumber: 1,
    weight: 100,
    reps: 5,
    completedAt: startedAt,
    strongName: 'Bench Press',
    notes: '',
    ...extra,
  });
  const session = (name, notes, sets) => ({
    name,
    notes,
    startedAt,
    endedAt: '2026-12-07T07:00:00-05:00',
    sample: false,
    sets,
  });
  const csv = sessionsToStrongCsv([
    session('=Squat day', 'normal note', [set({ weight: -45, reps: 8 })]),
    session('Push', '', [set({ strongName: '+Pull-up' })]),
    session('Push', '', [set({ strongName: '-Assisted dip' })]),
    session('Push', '', [set({ strongName: '@Curl' })]),
    session('Push', '', [set({ notes: '\tform cue' })]),
    session('Push', '', [set({ notes: '\rnext line' })]),
    session('Normal day', 'easy', [set({ strongName: 'Bench Press', notes: 'smooth' })]),
  ]);
  const rows = csv.trim().split('\r\n').slice(1).map((row) => row.split(','));
  assert.equal(rows[0][1], "'=Squat day");
  assert.equal(rows[0][3], 'Bench Press');
  assert.equal(rows[0][5], '-45');
  assert.equal(rows[0][6], '8');
  assert.equal(rows[0][10], 'normal note');
  assert.equal(rows[1][3], "'+Pull-up");
  assert.equal(rows[2][3], "'-Assisted dip");
  assert.equal(rows[3][3], "'@Curl");
  assert.equal(rows[4][9], "'\tform cue");
  assert.equal(rows[5][9], `"'\rnext line"`);
  assert.equal(rows[6][1], 'Normal day');
  assert.equal(rows[6][3], 'Bench Press');
  assert.equal(rows[6][9], 'smooth');
  assert.equal(rows[6][10], 'easy');
  assert.equal(rows[6][5], '100');
});

test('export header is the Strong column list, in order', async () => {
  const csv = sessionsToStrongCsv([]);
  assert.equal(csv.split('\r\n')[0], STRONG_HEADER.join(','));
  assert.deepEqual(STRONG_HEADER, [
    'Date', 'Workout Name', 'Duration', 'Exercise Name', 'Set Order', 'Weight', 'Reps',
    'Distance', 'Seconds', 'Notes', 'Workout Notes', 'RPE',
  ]);
});

test('US comma file round-trips and keeps quoted commas', async () => {
  const parsed = await parseStrongCsv(read('strong-us.csv'));
  assert.equal(parsed.ok, true);
  assert.equal(parsed.sessions.length, 2);
  const bench = parsed.sessions[0];
  assert.equal(bench.name, 'Full Body');
  assert.equal(bench.startedAt, '2026-12-07T06:10:00-05:00');
  assert.equal(bench.durationSec, 3900);
  assert.equal(bench.notes, 'Monday session');
  assert.equal(bench.sets[0].notes, 'said "hi", then pressed');
  assert.equal(bench.sets[0].weight, 135);
  assert.equal(bench.sets[0].weightUnit, 'lb');
  assert.equal(bench.sets[1].rpe, 7);
  assert.equal(bench.sets[2].strongName, 'Squat (Barbell)');
  const run = parsed.sessions[1];
  assert.equal(run.sets[0].distance, 3.1);
  assert.equal(run.sets[0].seconds, 1800);
  assert.equal(run.durationSec, 45 * 60);

  const again = await parseStrongCsv(sessionsToStrongCsv(asLogged(parsed.sessions)));
  assert.equal(again.ok, true);
  assert.deepEqual(comparable(again.sessions), comparable(parsed.sessions));
});

test('metric semicolon export keeps kilograms, skips rest rows, and reads warm-ups', async () => {
  const parsed = await parseStrongCsv(read('strong-metric.csv'));
  assert.equal(parsed.ok, true);
  assert.equal(parsed.restRowsSkipped, 1);
  assert.equal(parsed.sessions.length, 1);
  const sets = parsed.sessions[0].sets;
  assert.equal(sets.length, 3);
  assert.equal(sets[0].setKind, 'warmup');
  assert.equal(sets[0].weight, 20);
  assert.equal(sets[0].weightUnit, 'kg');
  assert.equal(sets[1].weight, 61.23492);
  assert.equal(sets[1].rpe, 8);
  assert.equal(sets[1].setKind, 'work');
  assert.equal(sets[2].distance, 1609.34);
  assert.equal(sets[2].distanceUnit, 'm');
  assert.equal(sets[2].seconds, 600);
  assert.equal(parsed.sessions[0].durationSec, 2700);
  assert.equal(parsed.sessions[0].notes, 'Monday');

  const csv = sessionsToStrongCsv(asLogged(parsed.sessions));
  assert.equal(csv.split('\r\n')[0], STRONG_HEADER.join(','));
  assert.equal(csv.includes('Rest Timer'), false);
  const again = await parseStrongCsv(csv, { weightUnit: 'kg', distanceUnit: 'm' });
  assert.deepEqual(comparable(again.sessions), comparable(parsed.sessions));
});

test('semicolon files with a decimal comma and a sep line', async () => {
  const parsed = await parseStrongCsv(read('strong-semicolon.csv'));
  assert.equal(parsed.ok, true);
  assert.equal(parsed.sessions[0].sets[0].weight, 61.25);
  assert.equal(parsed.sessions[0].sets[0].notes, 'felt good, solid');
  assert.equal(parsed.sessions[0].durationSec, 45 * 60);
});

test('Phalanx-only fields stay out of the Strong file', async () => {
  const csv = sessionsToStrongCsv([{
    name: 'Full Body',
    startedAt: '2026-12-07T06:10:00-05:00',
    endedAt: '2026-12-07T07:00:00-05:00',
    notes: 'session note',
    checkIn: { sleep: 2, soreness: 4 },
    cycleWeek: 'cycle-week-secret',
    sample: false,
    sets: [{
      exerciseName: 'Barbell Bench Press',
      strongName: 'Bench Press (Barbell)',
      setKind: 'work',
      setNumber: 1,
      weight: 135,
      weightUnit: 'lb',
      reps: 5,
      targetWeight: 999,
      targetReps: 8,
      completedAt: '2026-12-07T06:20:00-05:00',
      notes: '',
      rpe: null,
    }, {
      exerciseName: 'Skipped Lift',
      setKind: 'work',
      setNumber: 1,
      skipped: true,
      completedAt: null,
      weight: 50,
    }],
  }]);
  assert.equal(csv.includes('cycle-week-secret'), false);
  assert.equal(csv.includes('999'), false);
  assert.equal(csv.includes('Skipped Lift'), false);
  assert.equal(csv.includes('soreness'), false);
  const parsed = await parseStrongCsv(csv);
  assert.equal(parsed.sessions[0].sets.length, 1);
  assert.equal(parsed.sessions[0].sets[0].weight, 135);
});

test('exercise names match aliases and a second import reuses ids', async () => {
  assert.equal(suggestStandardName('Bench Press (Barbell)'), 'Barbell Bench Press');
  assert.equal(matchExercise('Bench Press (Barbell)', EXERCISES).name, 'Barbell Bench Press');
  assert.equal(matchExercise('RDL', EXERCISES).name, 'Barbell Romanian Deadlift');
  assert.equal(matchExercise('Totally Unknown Lift', EXERCISES), null);
  const bench = EXERCISES.find((exercise) => exercise.name === 'Barbell Bench Press');
  assert.equal(toStrongExerciseName(bench), 'Bench Press (Barbell)');

  const parsed = await parseStrongCsv(read('strong-us.csv'));
  const binding = {};
  for (const session of parsed.sessions) {
    for (const set of session.sets) {
      const found = matchExercise(set.strongName, EXERCISES);
      binding[set.strongName] = found
        ? { exerciseId: found.id, exerciseName: found.name }
        : { exerciseId: 'new-run', exerciseName: 'Outdoor Run' };
    }
  }
  let n = 0;
  const uuid = () => `id-${n += 1}`;
  const first = toPhalanxSessions({
    parsedSessions: parsed.sessions,
    binding,
    existingSessions: [],
    uuid,
    at: new Date('2026-12-09T17:00:00Z'),
  });
  const second = toPhalanxSessions({
    parsedSessions: parsed.sessions,
    binding,
    existingSessions: first,
    uuid,
    at: new Date('2026-12-09T18:00:00Z'),
  });
  assert.deepEqual(second.map((session) => session.id), first.map((session) => session.id));
  assert.deepEqual(
    second.flatMap((session) => session.sets.map((set) => set.id)),
    first.flatMap((session) => session.sets.map((set) => set.id)),
  );
  assert.equal(second[0].sets[0].exerciseName, 'Barbell Bench Press');
  assert.equal(second[0].sets[0].strongName, 'Bench Press (Barbell)');
});

test('current Strong header keeps offsets, set order, and quoted notes', async () => {
  const text = read('strong-current.csv');
  assert.equal(text.split('\n')[0], STRONG_CURRENT_HEADER.join(','));
  const parsed = await parseStrongCsv(text);
  assert.equal(parsed.ok, true, parsed.error);
  assert.equal(parsed.warnings.length, 0);
  assert.equal(parsed.sessions.length, 3);

  const holiday = parsed.sessions[0];
  assert.equal(holiday.name, 'Holiday Pump');
  assert.equal(holiday.startedAt, '2024-07-04T18:00:00-04:00');
  assert.equal(holiday.durationSec, 2400);
  assert.equal(holiday.notes, 'felt "springy", then heavy');
  const incline = holiday.sets.filter((set) => set.strongName === 'Incline Bench Press (Dumbbell)');
  assert.deepEqual(incline.map((set) => set.setOrderLabel), ['W', '1', '2', 'F']);
  assert.deepEqual(incline.map((set) => set.order), [1, 2, 3, 4]);
  assert.deepEqual(incline.map((set) => set.setKind), ['warmup', 'work', 'work', 'failure']);
  assert.deepEqual(incline.map((set) => set.setNumber), [1, 1, 2, 4]);
  assert.equal(incline[0].weight, 20);
  assert.equal(incline[0].weightUnit, 'lb');
  assert.equal(incline[0].restSec, 90);
  assert.equal(incline[0].group, 'A');
  assert.equal(incline[0].notes, 'said "hi", then pressed');
  assert.equal(incline[1].rpe, 7);
  assert.equal(incline[3].setKind, 'failure');
  assert.equal(incline[3].restSec, 180);
  const fly = holiday.sets.find((set) => set.strongName === 'Chest Fly (Dumbbell)');
  assert.equal(fly.order, 1);
  assert.equal(fly.group, 'A');
  assert.equal(fly.setNumber, 1);

  const run = parsed.sessions[1];
  assert.equal(run.startedAt, '2024-12-02T07:15:00-05:00');
  assert.equal(run.durationSec, 1500);
  assert.equal(run.notes, 'commute, then loops');
  assert.equal(run.sets[0].distance, 5280);
  assert.equal(run.sets[0].distanceUnit, 'ft');
  assert.equal(run.sets[0].seconds, 1200);
  assert.equal(run.sets[0].restSec, 30);
  assert.equal(run.sets[0].group, '');
  assert.equal(run.sets[0].weight, null);

  const offset = parsed.sessions[2];
  assert.equal(offset.startedAt, '2024-12-02T07:15:00-04:00');
  assert.deepEqual(offset.sets.map((set) => set.setKind), ['work', 'drop']);
  assert.deepEqual(offset.sets.map((set) => set.order), [1, 2]);
  assert.equal(offset.sets[1].setOrderLabel, 'D');
  assert.equal(offset.sets[0].weightUnit, 'lb');

  const exported = sessionsToStrongCsv(asLogged(parsed.sessions.filter((session) => session.name !== 'Offset Check')));
  assert.equal(exported.split('\r\n')[0], STRONG_HEADER.join(','));
  assert.equal(exported.includes('Timezone'), false);
  const again = await parseStrongCsv(exported);
  assert.deepEqual(
    comparable(again.sessions),
    comparable(parsed.sessions.filter((session) => session.name !== 'Offset Check')),
  );
});

test('current layout reads kilograms and a skipped date', async () => {
  const header = [
    'Date', 'Timezone', 'Workout', 'Workout Duration (s)', 'Group', 'Exercise', 'Set',
    'Weight (kg)', 'Reps', 'RPE', 'Distance (km)', 'Duration (s)', 'Rest Timer (s)',
    'Workout Notes', 'Exercise Notes',
  ];
  const parsed = await parseStrongCsv([
    header.join(','),
    '2024-01-02 08:00:00,Europe/Paris (+01:00),Morning,600,,Squat (Barbell),1,100,5,,2.5,30,60,,',
    'nope,Europe/Paris (+01:00),Morning,600,,Squat (Barbell),2,80,5,,,,,,',
  ].join('\n'));
  assert.equal(parsed.ok, true);
  assert.equal(parsed.sessions.length, 1);
  assert.equal(parsed.sessions[0].startedAt, '2024-01-02T08:00:00+01:00');
  assert.equal(parsed.sessions[0].sets.length, 1);
  assert.equal(parsed.sessions[0].sets[0].weight, 100);
  assert.equal(parsed.sessions[0].sets[0].weightUnit, 'kg');
  assert.equal(parsed.sessions[0].sets[0].distance, 2.5);
  assert.equal(parsed.sessions[0].sets[0].distanceUnit, 'km');
  assert.equal(parsed.sessions[0].sets[0].seconds, 30);
  assert.equal(parsed.warnings.length, 1);

  const rejected = await parseStrongCsv('Foo,Bar\n1,2\n');
  assert.equal(rejected.ok, false);
  assert.match(rejected.error, /Exercise Name/);
});
