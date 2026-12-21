import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  appScreenOpen,
  formatRestClock,
  restCountdownBody,
  REST_OVER_TAG,
  REST_TIMER_TAG,
} from '../js/notify.js';

test('the rest countdown text is a clock in the notification body', () => {
  assert.equal(formatRestClock(150), '2:30');
  assert.equal(formatRestClock(9), '0:09');
  assert.equal(restCountdownBody(90), '1:30 remaining');
  assert.equal(REST_TIMER_TAG, 'phalanx-rest-timer');
  assert.equal(REST_OVER_TAG, 'phalanx-rest');
});

test('the rest-over notice stays off while the app screen is open', () => {
  assert.equal(appScreenOpen({ visibilityState: 'visible' }), true);
  assert.equal(appScreenOpen({ visibilityState: 'hidden' }), false);
  const notify = readFileSync(new URL('../js/notify.js', import.meta.url), 'utf8');
  const workout = readFileSync(new URL('../js/screens/workout.js', import.meta.url), 'utf8');
  const app = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  assert.match(notify, /if \(visible\)/);
  assert.match(notify, /showRestCountdown/);
  assert.match(notify, /silent: true/);
  assert.match(workout, /showRestCountdown\(seconds\)/);
  assert.match(workout, /visible: appScreenOpen\(\)/);
  assert.match(app, /closeRestOverNotification/);
});
