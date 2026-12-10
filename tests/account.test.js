import assert from 'node:assert/strict';
import test from 'node:test';
import { ABOUT_USER_FIELDS } from '../js/drive.js';
import { beginSync, decideOwner, forgetOwner, mismatchCopy } from '../js/account.js';

function io(state) {
  const session = { token: '', identity: null };
  return {
    session,
    state,
    async about(token) {
      state.aboutCalls += 1;
      return state.accounts[token];
    },
    async readOwner() {
      return state.owner;
    },
    async writeOwner(owner) {
      state.owner = owner;
    },
  };
}

test('the Drive account lookup asks only for permissionId and email', () => {
  assert.equal(ABOUT_USER_FIELDS, 'user(permissionId,emailAddress)');
});

test('the first sign-in adopts the owner and the same account may sync', async () => {
  const state = {
    owner: null,
    aboutCalls: 0,
    accounts: {
      user: { permissionId: 'perm-user', emailAddress: 'user@example.com' },
    },
  };
  const first = await beginSync('user', io(state));
  assert.equal(first.adopted, true);
  assert.equal(first.upload, true);
  assert.equal(first.revoke, false);
  assert.equal(state.owner.permissionId, 'perm-user');
  assert.equal(state.owner.email, 'user@example.com');
  const again = await beginSync('user', io(state));
  assert.equal(again.upload, true);
  assert.equal(again.revoke, false);
  assert.equal(again.adopted, false);
  assert.equal(decideOwner(state.owner, { permissionId: 'perm-user', emailAddress: 'user@example.com' }).action, 'allow');
});

test('a different Google account is blocked and nothing is uploaded', async () => {
  const state = {
    owner: { permissionId: 'perm-user', email: 'user@example.com' },
    aboutCalls: 0,
    accounts: {
      other: { permissionId: 'perm-other', emailAddress: 'other@example.com' },
    },
  };
  const uploaded = [];
  const gate = await beginSync('other', io(state));
  if (gate.upload) uploaded.push('drive');
  assert.equal(gate.upload, false);
  assert.equal(gate.revoke, true);
  assert.equal(gate.owner.email, 'user@example.com');
  assert.deepEqual(uploaded, []);
  assert.equal(state.owner.permissionId, 'perm-user');
  const copy = mismatchCopy(gate.owner);
  assert.equal(copy.text, "This phone's Phalanx data belongs to user@example.com. To use a different Google account, sign in as user@example.com and sign out first, which removes that data from this phone.");
  assert.equal(copy.signInLabel, 'Sign in as user@example.com');
  assert.equal(copy.dismissLabel, 'Dismiss');
  assert.equal(decideOwner(state.owner, { permissionId: 'perm-other' }).action, 'block');
});

test('sign-out clears the owner', async () => {
  const session = { token: 'user', identity: { permissionId: 'perm-user' } };
  const state = { owner: { permissionId: 'perm-user', email: 'user@example.com' } };
  await forgetOwner({
    session,
    writeOwner: async (owner) => {
      state.owner = owner;
    },
  });
  assert.equal(state.owner, null);
  assert.equal(session.token, '');
  const next = await beginSync('other', {
    session,
    async about() {
      return { permissionId: 'perm-other', emailAddress: 'other@example.com' };
    },
    async readOwner() {
      return state.owner;
    },
    async writeOwner(owner) {
      state.owner = owner;
    },
  });
  assert.equal(next.adopted, true);
  assert.equal(next.upload, true);
  assert.equal(state.owner.permissionId, 'perm-other');
});
