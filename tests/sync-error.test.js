import assert from 'node:assert/strict';
import test from 'node:test';
import {
  backoffMs,
  explainSyncFailure,
  isTransientFailure,
  nextOffsetFromRange,
  parseGoogleError,
  retryTransient,
} from '../js/sync-error.js';

test('Google error JSON becomes a message and a reason', () => {
  const parsed = parseGoogleError(JSON.stringify({
    error: {
      code: 403,
      message: 'Insufficient Permission',
      errors: [{ reason: 'insufficientPermissions', message: 'Insufficient Permission' }],
    },
  }));
  assert.equal(parsed.message, 'Insufficient Permission');
  assert.equal(parsed.reason, 'insufficientPermissions');
  assert.deepEqual(parseGoogleError('not json'), { message: 'not json', reason: '' });
});

test('failure text includes the HTTP status and Google message, and offers the right buttons', () => {
  const denied = explainSyncFailure({
    status: 403,
    reason: 'insufficientPermissions',
    googleMessage: 'Insufficient Permission',
  });
  assert.match(denied.text, /403/);
  assert.match(denied.text, /Insufficient Permission/);
  assert.equal(denied.signIn, true);
  assert.equal(denied.retry, true);

  const missing = explainSyncFailure({ status: 401, reason: 'authError' });
  assert.equal(missing.signIn, true);
  assert.match(missing.text, /Sign-in expired|sign-in expired/i);

  const offline = explainSyncFailure({ reason: 'offline' }, { online: false });
  assert.match(offline.text, /offline|network/i);
  assert.equal(offline.signIn, false);

  const dropped = explainSyncFailure({ status: 0, reason: 'network', message: 'The network request to Google Drive failed.' });
  assert.match(dropped.text, /screen locks|interrupted/i);
  assert.equal(dropped.retry, true);
  assert.equal(dropped.signIn, false);

  const busy = explainSyncFailure({ status: 429, reason: 'rateLimitExceeded', googleMessage: 'Rate Limit Exceeded' });
  assert.match(busy.text, /429/);
  assert.match(busy.text, /Rate Limit Exceeded/);
  assert.equal(busy.signIn, false);
});

test('transient failures retry with backoff and auth failures do not', async () => {
  const waits = [];
  let calls = 0;
  const result = await retryTransient(async () => {
    calls += 1;
    if (calls < 3) {
      const error = /** @type {Error & { status: number }} */ (new Error('busy'));
      error.status = 503;
      throw error;
    }
    return 'saved';
  }, {
    wait: (ms) => { waits.push(ms); },
  });
  assert.equal(result, 'saved');
  assert.deepEqual(waits, [backoffMs(0), backoffMs(1)]);
  assert.equal(isTransientFailure({ status: 401, reason: 'authError' }), false);
  assert.equal(isTransientFailure({ status: 0, reason: 'timeout' }), true);

  await assert.rejects(() => retryTransient(async () => {
    const error = /** @type {Error & { status: number, reason: string }} */ (new Error('denied'));
    error.status = 401;
    error.reason = 'authError';
    throw error;
  }, { wait: () => { throw new Error('should not wait'); } }));
});

test('a resumable upload continues after the last received byte', () => {
  assert.equal(nextOffsetFromRange('bytes=0-99'), 100);
  assert.equal(nextOffsetFromRange('bytes=0-0'), 1);
  assert.equal(nextOffsetFromRange(''), 0);
});
