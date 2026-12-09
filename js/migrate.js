import { EXERCISES, strongOwnerId, withCatalog } from './catalog.js';
import { getDoc, listDocs, putDoc, getMeta, setMeta } from './db.js';
import { classifyPairing } from './names.js';
import { collectSessions, FILES } from './model.js';
import { nowIso } from './time.js';
import { scheduleSync } from './sync.js';

function bump(map, key, make) {
  const row = map.get(key) || make();
  row.sets += 1;
  map.set(key, row);
  return row;
}

/**
 * One-time data migration. This id is not the app version: phones that already
 * ran it stored "1.0.3" while the app was still labeled 1.0.3. Leaving the
 * string unchanged stops 0.1.4 from running the migration again.
 */
export const ALIAS_MIGRATION_ID = '1.0.3';

/**
 * Move 0.1.2 customs and wrong-equipment imports onto the catalog id their Strong name now aliases.
 * Sets with no stored Strong name stay put, and the report says so.
 */
export function planAliasMigration({ stored = [], sessions = [], catalog = EXERCISES } = {}) {
  const catalogIds = new Set(catalog.map((exercise) => exercise.id));
  const storedById = new Map((stored || []).filter((record) => record?.id).map((record) => [record.id, record]));
  const changes = new Map();
  const repointed = new Map();
  const left = new Map();

  for (const session of sessions || []) {
    if (!session || session.deleted || session.sample) continue;
    for (const set of session.sets || []) {
      if (!set || set.deleted) continue;
      const source = String(set.strongName || '').trim();
      if (source) {
        const hit = classifyPairing(source, catalog);
        if (hit.status === 'matched' && hit.exercise.id !== set.exerciseId) {
          changes.set(set.id, {
            exerciseId: hit.exercise.id,
            exerciseName: hit.exercise.name,
            strongName: source,
          });
          bump(repointed, `${source}→${hit.exercise.id}`, () => ({
            strongName: source,
            fromId: set.exerciseId,
            toId: hit.exercise.id,
            toName: hit.exercise.name,
            sets: 0,
          }));
        }
        continue;
      }
      const record = storedById.get(set.exerciseId);
      if (record && !catalogIds.has(record.id) && record.name) {
        const hit = classifyPairing(record.name, catalog);
        if (hit.status === 'matched') {
          changes.set(set.id, {
            exerciseId: hit.exercise.id,
            exerciseName: hit.exercise.name,
            strongName: record.name,
          });
          bump(repointed, `${record.name}→${hit.exercise.id}`, () => ({
            strongName: record.name,
            fromId: set.exerciseId,
            toId: hit.exercise.id,
            toName: hit.exercise.name,
            sets: 0,
          }));
        } else {
          bump(left, record.id, () => ({
            exerciseId: record.id,
            exerciseName: record.name,
            sets: 0,
            reason: 'This custom exercise does not match a built-in name, and the set has no Strong name.',
          }));
        }
        continue;
      }
      const bad = (record?.aliases || []).filter((alias) => strongOwnerId(alias) && strongOwnerId(alias) !== record.id);
      if (bad.length) {
        bump(left, `${record.id}:${bad[0]}`, () => ({
          exerciseId: record.id,
          exerciseName: record.name,
          sets: 0,
          reason: `No Strong name was stored on the set. It stayed on ${record.name}. ${bad[0]} now belongs to a different exercise.`,
        }));
      }
    }
  }

  const used = new Set();
  for (const session of sessions || []) {
    for (const set of session?.sets || []) {
      if (!set || set.deleted) continue;
      used.add(changes.get(set.id)?.exerciseId || set.exerciseId);
    }
  }
  const customsRemoved = [];
  for (const record of stored || []) {
    if (!record || record.deleted || catalogIds.has(record.id)) continue;
    const hit = record.name ? classifyPairing(record.name, catalog) : null;
    if (hit?.status === 'matched' && !used.has(record.id)) customsRemoved.push(record.name);
  }

  return {
    changes,
    report: {
      repointed: [...repointed.values()],
      customsRemoved,
      leftWithoutSource: [...left.values()],
    },
  };
}

export async function runAliasMigration() {
  if ((await getMeta('aliasMigration')) === ALIAS_MIGRATION_ID) return null;
  const exerciseDoc = await getDoc(FILES.exercises);
  const stored = exerciseDoc?.records || [];
  const docs = await listDocs();
  const sessions = collectSessions(docs).filter((session) => session && !session.sample);
  const plan = planAliasMigration({ stored, sessions, catalog: EXERCISES });
  const stamp = nowIso();
  for (const entry of docs) {
    if (entry.doc?.format !== 'phalanx.exercise.sessions') continue;
    const doc = structuredClone(entry.doc);
    let changed = false;
    for (const session of doc.records || []) {
      for (const set of session.sets || []) {
        const next = plan.changes.get(set?.id);
        if (!next) continue;
        set.exerciseId = next.exerciseId;
        set.exerciseName = next.exerciseName;
        set.strongName = set.strongName || next.strongName;
        set.updatedAt = stamp;
        session.updatedAt = stamp;
        changed = true;
      }
    }
    if (changed) {
      doc.updatedAt = stamp;
      await putDoc(entry.key, doc, { dirty: true, enqueue: true });
    }
  }
  const merged = withCatalog(stored).map((exercise) => ({
    ...exercise,
    aliases: (exercise.aliases || []).filter((alias) => !strongOwnerId(alias) || strongOwnerId(alias) === exercise.id),
    updatedAt: exercise.updatedAt || stamp,
  }));
  const removed = new Set(plan.report.customsRemoved);
  for (const record of stored) {
    if (!record || !removed.has(record.name)) continue;
    const existing = merged.find((exercise) => exercise.id === record.id);
    if (existing) {
      existing.deleted = true;
      existing.updatedAt = stamp;
    }
  }
  await putDoc(FILES.exercises, {
    format: 'phalanx.exercise.exercises',
    version: 1,
    timezone: 'America/New_York',
    updatedAt: stamp,
    records: merged,
  }, { dirty: true, enqueue: true });
  await setMeta('aliasMigration', ALIAS_MIGRATION_ID);
  await setMeta('aliasMigrationReport', plan.report);
  scheduleSync();
  return plan.report;
}
