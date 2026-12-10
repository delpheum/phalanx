import { getMeta, setMeta } from './db.js';
import { chooseAction } from './dialog.js';
import { ABOUT_USER_FIELDS, driveUser } from './drive.js';

export { ABOUT_USER_FIELDS };
export const OWNER_META = 'dataOwner';

const session = { token: '', identity: null };

export function clearSessionAccount() {
  session.token = '';
  session.identity = null;
}

export function sessionPermissionId(token) {
  if (!token || session.token !== token) return '';
  return session.identity?.permissionId || '';
}

export function decideOwner(stored, incoming) {
  const permissionId = incoming?.permissionId || '';
  const email = incoming?.emailAddress || incoming?.email || '';
  if (!permissionId) return { action: 'error', owner: stored || null };
  if (!stored?.permissionId) return { action: 'adopt', owner: { permissionId, email } };
  if (stored.permissionId === permissionId) {
    return { action: 'allow', owner: { permissionId, email: stored.email || email } };
  }
  return { action: 'block', owner: stored };
}

export function mismatchCopy(owner) {
  const email = owner?.email || 'the account that owns this phone';
  return {
    title: 'Different Google account',
    text: `This phone's Phalanx data belongs to ${email}. To use a different Google account, sign in as ${email} and sign out first, which removes that data from this phone.`,
    signInLabel: `Sign in as ${email}`,
    dismissLabel: 'Dismiss',
  };
}

export async function beginSync(token, io = defaultIo()) {
  if (!token) return { upload: false, revoke: false, owner: null, adopted: false };
  const cache = io.session;
  let identity = cache.token === token ? cache.identity : null;
  if (!identity) {
    identity = await io.about(token);
    cache.token = token;
    cache.identity = identity;
  }
  const stored = await io.readOwner();
  const decision = decideOwner(stored, identity);
  if (decision.action === 'adopt') {
    await io.writeOwner(decision.owner);
    return { upload: true, revoke: false, owner: decision.owner, adopted: true };
  }
  if (decision.action === 'allow') {
    return { upload: true, revoke: false, owner: decision.owner, adopted: false };
  }
  cache.token = '';
  cache.identity = null;
  return { upload: false, revoke: true, owner: decision.owner, adopted: false };
}

/**
 * @param {{ session: { token: string, identity: any }, writeOwner: (owner: any) => Promise<void> }} [io]
 */
export async function forgetOwner(io = defaultIo()) {
  io.session.token = '';
  io.session.identity = null;
  await io.writeOwner(null);
}

let mismatchOpen = null;

export function presentMismatch(owner) {
  if (mismatchOpen) return mismatchOpen;
  const copy = mismatchCopy(owner);
  const parent = typeof document !== 'undefined' ? document.body : null;
  mismatchOpen = chooseAction(parent, {
    title: copy.title,
    text: copy.text,
    actions: [
      { id: 'sign-in', label: copy.signInLabel, primary: true },
      { id: 'dismiss', label: copy.dismissLabel },
    ],
  }).finally(() => {
    mismatchOpen = null;
  });
  return mismatchOpen;
}

function defaultIo() {
  return {
    session,
    about: driveUser,
    readOwner: () => getMeta(OWNER_META),
    writeOwner: (owner) => setMeta(OWNER_META, owner),
  };
}
