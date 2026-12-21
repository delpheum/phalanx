import { getRaw, putDoc, removeQueueFor } from './db.js';
import { fileKeyForSession, upsertSession } from './model.js';
import { clearScheduledRest, closeRestNotifications } from './notify.js';
import { paintStatus, scheduleSync } from './sync.js';
import { nowIso } from './time.js';
import { releaseWake } from './wake.js';

export const CANCEL_WORKOUT_PROMPT = {
  title: 'Cancel this workout?',
  text: "Sets you've logged in this workout will be discarded.",
  confirmLabel: 'Cancel workout',
  cancelLabel: 'Keep workout',
  danger: true,
  focusCancel: true,
};

export function confirmedCancel(returnValue) {
  return returnValue === 'ok';
}

function markDiscarded(session, at) {
  return {
    ...session,
    deleted: true,
    updatedAt: at,
    restEndsAt: null,
    restAlerted: true,
    sets: (session?.sets || []).map((set) => (set ? { ...set, deleted: true, updatedAt: at } : set)),
  };
}

/**
 * Decide what to store and what to do with the Drive queue.
 * A file that already exists on Drive keeps a deleted session so a later merge cannot bring it back.
 * A file that has never been uploaded drops the session and drops the queue entry when nothing else is pending.
 */
export function planCancel(raw, session, at = nowIso()) {
  const key = fileKeyForSession(session);
  const cleanup = { clearRest: true, releaseWake: true, templates: 'unchanged' };
  if (!raw?.doc) {
    return { ...cleanup, key, write: false, doc: null, dirty: false, enqueue: false, removeQueue: true, deletion: false, session: null };
  }
  if (raw.fileId) {
    const discarded = markDiscarded(session, at);
    return {
      ...cleanup,
      key,
      write: true,
      doc: upsertSession(raw.doc, discarded),
      dirty: true,
      enqueue: true,
      removeQueue: false,
      deletion: true,
      session: discarded,
    };
  }
  const records = (raw.doc.records || []).filter((record) => record && record.id !== session.id);
  const enqueue = records.length > 0 && raw.dirty !== false;
  return {
    ...cleanup,
    key,
    write: true,
    doc: {
      ...raw.doc,
      format: raw.doc.format || 'phalanx.exercise.sessions',
      version: raw.doc.version || 1,
      updatedAt: at,
      records,
    },
    dirty: enqueue,
    enqueue,
    removeQueue: !enqueue,
    deletion: false,
    session: null,
  };
}

export function nextQueue(queue, plan) {
  const kept = (queue || []).filter((item) => item && item.key !== plan.key);
  if (plan.enqueue) kept.push({ key: plan.key, deletion: Boolean(plan.deletion) });
  return kept;
}

export async function cancelInProgressWorkout(session, io = {}) {
  const storage = {
    getRaw,
    putDoc,
    removeQueueFor,
    clearScheduledRest: async () => {
      await clearScheduledRest();
      await closeRestNotifications();
    },
    releaseWake,
    scheduleSync,
    paintStatus,
    stopTimer() {},
    ...io,
  };
  const raw = await storage.getRaw(fileKeyForSession(session));
  const plan = planCancel(raw, session);
  try {
    if (plan.write) {
      await storage.putDoc(plan.key, plan.doc, { dirty: plan.dirty, enqueue: plan.enqueue });
    }
    if (plan.removeQueue) await storage.removeQueueFor(plan.key);
  } finally {
    await storage.clearScheduledRest();
    await storage.releaseWake();
    storage.stopTimer?.();
  }
  if (plan.enqueue) storage.scheduleSync?.();
  else await storage.paintStatus?.();
  return plan;
}
