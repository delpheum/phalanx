import { getDoc, listDocs, putDoc, setMeta } from './db.js';
import { toPhalanxSessions } from './import-strong.js';
import { collectSessions, fileKeyForSession, FILES, upsertSession } from './model.js';
import { claimSave, importSaveKey, releaseSave } from './once.js';
import { nowIso } from './time.js';
import { scheduleSync } from './sync.js';

export async function commitStrongImport({ parsedSessions, binding, exercises }) {
  const saveKey = importSaveKey(parsedSessions);
  if (!claimSave('import', saveKey)) return 0;
  try {
  const docs = await listDocs();
  const existing = collectSessions(docs);
  const sessions = toPhalanxSessions({
    parsedSessions,
    binding,
    existingSessions: existing,
    uuid: () => crypto.randomUUID(),
  });
  const byMonth = new Map();
  for (const session of sessions) {
    const key = fileKeyForSession(session);
    if (!byMonth.has(key)) byMonth.set(key, (await getDoc(key)) || null);
    byMonth.set(key, upsertSession(byMonth.get(key), session));
  }
  for (const [key, doc] of byMonth) {
    await putDoc(key, doc, { dirty: true, enqueue: true });
  }
  const records = exercises.map((exercise) => ({ ...exercise, aliases: [...(exercise.aliases || [])] }));
  const stamp = nowIso();
  for (const [strongName, bound] of Object.entries(binding)) {
    let exercise = records.find((item) => item.id === bound.exerciseId);
    if (!exercise) {
      exercise = {
        id: bound.exerciseId,
        name: bound.exerciseName,
        aliases: [],
        role: 'accessory',
        restSec: 90,
        equipment: bound.equipment || 'other',
        type: bound.type || (bound.equipment === 'bodyweight' ? 'bodyweight' : 'weights'),
        muscles: [],
        swapGroup: 'custom',
        deleted: false,
        updatedAt: stamp,
      };
      records.push(exercise);
    }
    if (exercise.name !== strongName && !exercise.aliases.includes(strongName)) {
      exercise.aliases.push(strongName);
      exercise.updatedAt = stamp;
    }
  }
  await putDoc(FILES.exercises, {
    format: 'phalanx.exercise.exercises',
    version: 1,
    timezone: 'America/New_York',
    updatedAt: stamp,
    records,
  }, { dirty: true, enqueue: true });
  await setMeta('pendingImport', null);
  scheduleSync();
  return sessions.length;
  } catch (error) {
    releaseSave('import', saveKey);
    throw error;
  }
}

/** Point a Strong name at a different exercise and move the sets that used that name. */
export async function rebindStrongName({ strongName, exerciseId, exerciseName, equipment, type }) {
  const exerciseDoc = await getDoc(FILES.exercises);
  const records = (exerciseDoc?.records || []).map((exercise) => ({
    ...exercise,
    aliases: [...(exercise.aliases || [])],
    userAliases: [...(exercise.userAliases || [])],
  }));
  const stamp = nowIso();
  for (const exercise of records) {
    const index = exercise.aliases.indexOf(strongName);
    if (index >= 0) {
      exercise.aliases.splice(index, 1);
      exercise.updatedAt = stamp;
    }
    const userIndex = exercise.userAliases.indexOf(strongName);
    if (userIndex >= 0) {
      exercise.userAliases.splice(userIndex, 1);
      exercise.updatedAt = stamp;
    }
  }
  let exercise = records.find((item) => item.id === exerciseId);
  if (!exercise) {
    exercise = {
      id: exerciseId,
      name: exerciseName,
      aliases: [],
      userAliases: [],
      role: 'accessory',
      restSec: 90,
      equipment: equipment || 'other',
      type: type || 'weights',
      muscles: [],
      swapGroup: 'custom',
      deleted: false,
      updatedAt: stamp,
    };
    records.push(exercise);
  }
  if (!exercise.userAliases.includes(strongName)) {
    exercise.userAliases.push(strongName);
    exercise.updatedAt = stamp;
  }

  const docs = await listDocs();
  const used = new Set();
  for (const entry of docs) {
    if (entry.doc?.format !== 'phalanx.exercise.sessions') continue;
    const doc = structuredClone(entry.doc);
    let changed = false;
    for (const session of doc.records || []) {
      let sessionChanged = false;
      for (const set of session.sets || []) {
        if (!set || set.deleted) continue;
        if (set.strongName !== strongName) {
          if (set.exerciseId) used.add(set.exerciseId);
          continue;
        }
        if (set.exerciseId !== exerciseId || set.exerciseName !== exerciseName) {
          set.exerciseId = exerciseId;
          set.exerciseName = exerciseName;
          set.updatedAt = stamp;
          sessionChanged = true;
        }
        if (set.exerciseId) used.add(set.exerciseId);
      }
      if (sessionChanged) {
        session.updatedAt = stamp;
        changed = true;
      }
    }
    if (changed) {
      doc.updatedAt = stamp;
      await putDoc(entry.key, doc, { dirty: true, enqueue: true });
    }
  }

  for (const item of records) {
    if (item.swapGroup === 'custom' && item.id !== exerciseId && !item.deleted && !used.has(item.id)) {
      if (item.name === strongName && item.aliases.length === 0) {
        item.deleted = true;
        item.updatedAt = stamp;
      }
    }
  }

  await putDoc(FILES.exercises, {
    format: 'phalanx.exercise.exercises',
    version: 1,
    timezone: 'America/New_York',
    updatedAt: stamp,
    records,
  }, { dirty: true, enqueue: true });
  scheduleSync();
}
