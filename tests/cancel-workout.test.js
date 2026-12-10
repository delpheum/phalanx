import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  CANCEL_WORKOUT_PROMPT,
  cancelInProgressWorkout,
  confirmedCancel,
  nextQueue,
  planCancel,
} from '../js/cancel-workout.js';
import { confirmedAsk } from '../js/dialog.js';

const at = '2026-12-10T11:00:00-05:00';
const sessionKey = 'exercise/sessions-2026-12.json';

function session(extra = {}) {
  return {
    id: 'sess-1',
    month: '2026-12',
    date: '2026-12-10',
    startedAt: '2026-12-10T06:00:00-05:00',
    endedAt: null,
    templateId: 'tmpl-1',
    name: 'Push',
    restEndsAt: '2026-12-10T06:05:00-05:00',
    restAlerted: false,
    sets: [{ id: 'set-1', exerciseId: 'ex-bench', weight: 50, reps: 5, deleted: false }],
    deleted: false,
    ...extra,
  };
}

function memoryIo(raw, queue) {
  const calls = [];
  const state = { raw, queue: queue.map((item) => ({ ...item })) };
  return {
    calls,
    state,
    async getRaw() {
      calls.push('getRaw');
      return state.raw;
    },
    async putDoc(key, doc, opts) {
      calls.push({ put: { key, doc, opts } });
      state.raw = { ...(state.raw || {}), key, doc, dirty: opts.dirty, fileId: state.raw?.fileId || null };
      if (opts.enqueue) {
        state.queue = nextQueue(state.queue, { key, enqueue: true, deletion: Boolean(planCancel(raw, session(), at).deletion && state.raw.fileId) });
      }
    },
    async removeQueueFor(key) {
      calls.push({ removeQueue: key });
      state.queue = state.queue.filter((item) => item.key !== key);
    },
    async clearScheduledRest() {
      calls.push('clearRest');
    },
    async releaseWake() {
      calls.push('wake');
    },
    stopTimer() {
      calls.push('stopTimer');
    },
    scheduleSync() {
      calls.push('sync');
    },
    async paintStatus() {
      calls.push('paint');
    },
  };
}

test('both screens ask before cancelling, and Keep is the default', () => {
  assert.equal(CANCEL_WORKOUT_PROMPT.title, 'Cancel this workout?');
  assert.equal(CANCEL_WORKOUT_PROMPT.text, "Sets you've logged in this workout will be discarded.");
  assert.equal(CANCEL_WORKOUT_PROMPT.cancelLabel, 'Keep workout');
  assert.equal(CANCEL_WORKOUT_PROMPT.confirmLabel, 'Cancel workout');
  assert.equal(CANCEL_WORKOUT_PROMPT.danger, true);
  assert.equal(CANCEL_WORKOUT_PROMPT.focusCancel, true);
  assert.equal(confirmedCancel('ok'), true);
  assert.equal(confirmedCancel('cancel'), false);
  assert.equal(confirmedCancel(''), false);
  assert.equal(confirmedAsk(''), false);
  const home = readFileSync(new URL('../js/screens/home.js', import.meta.url), 'utf8');
  const workout = readFileSync(new URL('../js/screens/workout.js', import.meta.url), 'utf8');
  const dialog = readFileSync(new URL('../js/dialog.js', import.meta.url), 'utf8');
  assert.equal((home.match(/'Cancel workout'/g) || []).length, 1);
  assert.match(home, /active \? h\('button'[\s\S]*?'Cancel workout'/);
  assert.match(home, /In progress/);
  assert.doesNotMatch(home, /class: 'in-progress'/);
  assert.match(home, /if \(!yes\) return/);
  assert.match(workout, /class: 'btn danger cancel-workout'/);
  assert.match(workout, /if \(!yes\) return/);
  const finishButton = workout.indexOf("}, 'Finish')");
  const cancelButton = workout.indexOf("class: 'btn danger cancel-workout'");
  assert.equal((workout.match(/'Cancel workout'/g) || []).length, 1);
  assert.ok(cancelButton > 0 && finishButton > cancelButton);
  const cancelBody = workout.slice(workout.indexOf('async function cancelWorkout'), workout.indexOf('async function saveAsTemplate'));
  assert.match(cancelBody, /cancelInProgressWorkout/);
  assert.doesNotMatch(cancelBody, /templateDiffers|templateFromWorkoutEdits|saveTemplateRecords/);
  assert.match(dialog, /focusCancel \? keep : ok/);
  assert.match(dialog, /dialog\.close\(''\)/);
});

test('Keep workout does not discard sets or touch the timer and queue', async () => {
  const current = session();
  const io = memoryIo({
    dirty: true,
    doc: { format: 'phalanx.exercise.sessions', version: 1, records: [current] },
  }, [{ key: sessionKey }, { key: 'exercise/templates.json' }]);
  assert.equal(confirmedCancel('cancel'), false);
  assert.deepEqual(io.state.queue.map((item) => item.key), [sessionKey, 'exercise/templates.json']);
  assert.equal(io.calls.length, 0);
  assert.equal(current.sets[0].deleted, false);
  assert.equal(current.restEndsAt, '2026-12-10T06:05:00-05:00');
});

test('confirming cancel drops a workout that has not been uploaded and clears the timer', async () => {
  const current = session();
  const otherKey = 'exercise/templates.json';
  const io = memoryIo({
    dirty: true,
    fileId: null,
    doc: { format: 'phalanx.exercise.sessions', version: 1, records: [current] },
  }, [{ key: sessionKey }, { key: otherKey }]);
  const plan = await cancelInProgressWorkout(current, io);
  assert.equal(plan.enqueue, false);
  assert.equal(plan.removeQueue, true);
  assert.equal(plan.templates, 'unchanged');
  assert.equal(plan.doc.records.some((record) => record.id === current.id), false);
  assert.deepEqual(io.state.queue.map((item) => item.key), [otherKey]);
  assert.ok(io.calls.includes('clearRest'));
  assert.ok(io.calls.includes('wake'));
  assert.ok(io.calls.includes('stopTimer'));
  assert.equal(io.calls.includes('sync'), false);
  assert.deepEqual(io.calls.find((call) => call.removeQueue), { removeQueue: sessionKey });
});

test('a workout already on Drive is written as a deletion and other queue entries stay', async () => {
  const current = session();
  const older = { id: 'sess-old', startedAt: '2026-12-01T06:00:00-05:00', deleted: false, sets: [] };
  const io = memoryIo({
    dirty: false,
    fileId: 'drive-9',
    doc: { format: 'phalanx.exercise.sessions', version: 1, records: [older, current] },
  }, [{ key: 'core/settings.json' }]);
  const plan = planCancel(io.state.raw, current, at);
  const queued = nextQueue([{ key: 'core/settings.json' }, { key: sessionKey }], plan);
  assert.equal(plan.deletion, true);
  assert.equal(plan.enqueue, true);
  assert.deepEqual(queued.map((item) => item.key), ['core/settings.json', sessionKey]);
  assert.equal(queued.find((item) => item.key === sessionKey).deletion, true);
  const discarded = plan.doc.records.find((record) => record.id === current.id);
  assert.equal(discarded.deleted, true);
  assert.equal(discarded.templateId, 'tmpl-1');
  assert.equal(discarded.restEndsAt, null);
  assert.equal(discarded.sets[0].deleted, true);
  assert.equal(plan.doc.records.find((record) => record.id === 'sess-old').deleted, false);
  const saved = await cancelInProgressWorkout(current, io);
  assert.equal(saved.deletion, true);
  assert.ok(io.calls.includes('clearRest'));
  assert.ok(io.calls.includes('wake'));
  assert.ok(io.calls.includes('stopTimer'));
  assert.ok(io.calls.includes('sync'));
  const put = io.calls.find((call) => call.put);
  assert.equal(put.put.opts.enqueue, true);
  assert.equal(put.put.opts.dirty, true);
  assert.equal(put.put.doc.records.find((record) => record.id === current.id).deleted, true);
  assert.equal(io.calls.some((call) => call.removeQueue), false);
});

test('cancelling one new session keeps another session in a file that has not been uploaded', () => {
  const current = session();
  const other = { id: 'sess-2', startedAt: '2026-12-08T06:00:00-05:00', deleted: false, sets: [{ id: 'set-2', deleted: false }] };
  const raw = {
    dirty: true,
    doc: { format: 'phalanx.exercise.sessions', version: 1, records: [other, current] },
  };
  const plan = planCancel(raw, current, at);
  assert.equal(plan.deletion, false);
  assert.equal(plan.enqueue, true);
  assert.equal(plan.removeQueue, false);
  assert.deepEqual(plan.doc.records.map((record) => record.id), ['sess-2']);
  const queued = nextQueue([{ key: sessionKey }, { key: 'exercise/templates.json' }], plan);
  assert.deepEqual(queued.map((item) => `${item.key}:${item.deletion ? 'deletion' : 'update'}`), [
    'exercise/templates.json:update',
    `${sessionKey}:update`,
  ]);
});
