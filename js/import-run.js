import { getDoc, listDocs, putDoc, setMeta } from './db.js';
import { toPhalanxSessions } from './import-strong.js';
import { collectSessions, fileKeyForSession, FILES, upsertSession } from './model.js';
import { nowIso } from './time.js';
import { scheduleSync } from './sync.js';

export async function commitStrongImport({ parsedSessions, binding, exercises }) {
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
        equipment: 'other',
        type: 'weights',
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
}
