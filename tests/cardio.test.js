import assert from 'node:assert/strict';
import test from 'node:test';
import {
  cardioFileKey,
  collectCardio,
  durationFromMinutes,
  formatPace,
  formatSpeed,
  isCardioKey,
  liveCardio,
  makeCardioSession,
  paceSecPerUnit,
  speedPerHour,
  upsertCardioSession,
} from '../js/cardio.js';
import { isLiveKey } from '../js/sync.js';
import { formatForKey, normalizeDoc } from '../js/normalize.js';
import { cardioProgressionHint, progressionHints, weekPlanView } from '../js/weekly-plan.js';

test('run and bike sessions store date, duration, distance, and notes', () => {
  const run = makeCardioSession({
    kind: 'run',
    date: '2026-12-21',
    durationSec: durationFromMinutes(30, 0),
    distance: 3.1,
    distanceUnit: 'mi',
    notes: 'Easy',
    id: 'run-1',
    at: '2026-12-21T08:00:00-05:00',
  });
  assert.equal(run.kind, 'run');
  assert.equal(run.month, '2026-12');
  assert.equal(cardioFileKey(run), 'cardio/run-2026-12.json');
  assert.equal(isCardioKey(cardioFileKey(run)), true);
  assert.equal(isLiveKey('cardio/run-2026-12.json'), true);
  assert.equal(isLiveKey('cardio/bike-2026-12.json'), true);
  assert.equal(formatForKey('cardio/bike-2026-12.json'), 'phalanx.cardio.bike');
  const bike = makeCardioSession({
    kind: 'bike',
    date: '2026-12-21',
    durationSec: 3600,
    distance: 18,
    distanceUnit: 'mi',
    id: 'bike-1',
    at: '2026-12-21T09:00:00-05:00',
  });
  assert.equal(bike.kind, 'bike');
  assert.equal(makeCardioSession({ kind: 'run', date: '2026-12-21', durationSec: 0 }), null);
});

test('pace and speed calculate from duration and distance', () => {
  assert.equal(paceSecPerUnit(1800, 3), 600);
  assert.equal(formatPace(1800, 3, 'mi'), '10:00 /mi');
  assert.equal(speedPerHour(3600, 18), 18);
  assert.equal(formatSpeed(3600, 18, 'mi'), '18 mi/h');
  assert.equal(formatPace(1800, 0, 'mi'), '');
});

test('cardio files merge by id and deleted sessions drop out of the recent list', () => {
  const first = makeCardioSession({
    kind: 'run',
    date: '2026-12-20',
    durationSec: 1500,
    distance: 2.5,
    distanceUnit: 'mi',
    id: 'run-1',
    at: '2026-12-20T08:00:00-05:00',
  });
  const doc = upsertCardioSession(null, first);
  const gone = upsertCardioSession(doc, { ...first, deleted: true, updatedAt: '2026-12-21T08:00:00-05:00' });
  const listed = collectCardio([{ key: 'cardio/run-2026-12.json', doc: gone }], 'run');
  assert.equal(listed.length, 1);
  assert.equal(liveCardio(listed, 'run').length, 0);
  const norm = normalizeDoc('cardio/run-2026-12.json', gone);
  assert.equal(norm.ok, true);
  assert.equal(norm.doc.records[0].deleted, true);
});

test('weekly plan matches planned days to finished sessions and hints the next target', () => {
  const days = weekPlanView({
    program: { days: ['monday'], runDays: ['wednesday'], bikeDays: ['friday'] },
    liftSessions: [{ id: 'lift', date: '2026-12-21', endedAt: '2026-12-21T07:00:00-05:00', deleted: false }],
    cardioSessions: [{ id: 'run', kind: 'run', date: '2026-12-23', durationSec: 1800, deleted: false }],
    weekStart: '2026-12-21',
    weekStartsOn: 'monday',
    today: '2026-12-21',
  });
  assert.equal(days[0].plannedLift, true);
  assert.equal(days[0].liftDone, true);
  assert.equal(days[2].plannedRun, true);
  assert.equal(days[2].runDone, true);
  assert.equal(days[4].plannedBike, true);
  assert.equal(days[4].bikeDone, false);
  const hints = progressionHints({
    planExercises: [{ exerciseId: 'bench', targetReps: 5, targetWeight: 95 }],
    sessions: [{
      id: 's1',
      endedAt: '2026-12-21T07:00:00-05:00',
      startedAt: '2026-12-21T06:00:00-05:00',
      deleted: false,
      sets: [{ exerciseId: 'bench', completedAt: 't', reps: 5, weight: 95, weightUnit: 'lb', setKind: 'work', deleted: false }],
    }],
    exerciseFor: () => ({ name: 'Barbell Bench Press' }),
    jump: 5,
    unit: 'lb',
  });
  assert.match(hints[0].text, /Next target 100 lb/);
  assert.match(cardioProgressionHint([{ kind: 'run', durationSec: 1800, deleted: false }], 'run'), /35 min/);
});
