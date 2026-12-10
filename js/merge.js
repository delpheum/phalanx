import { DATA_VERSION, isFutureVersion } from './normalize.js';
import { compareTime, laterTimestamp } from './time.js';

function clone(value) {
  if (typeof structuredClone === 'function') return structuredClone(value);
  return JSON.parse(JSON.stringify(value));
}

function hasId(item) {
  return Boolean(item && typeof item === 'object' && !Array.isArray(item) && typeof item.id === 'string' && item.id);
}

/**
 * Union record arrays by id.
 * The first list is local. On an equal updatedAt, local scalar fields win.
 * Nested arrays of id'd records merge the same way, so a set is never dropped or doubled.
 * String aliases are unioned so a name learned on one device is kept.
 */
export function mergeRecordArrays(localList, remoteList) {
  const map = new Map();
  const order = [];
  function take(rec, incoming) {
    if (!hasId(rec)) return;
    if (!map.has(rec.id)) {
      map.set(rec.id, clone(rec));
      order.push(rec.id);
      return;
    }
    map.set(rec.id, mergeRecord(map.get(rec.id), incoming ? clone(rec) : clone(rec)));
  }
  for (const rec of localList || []) take(rec, false);
  for (const rec of remoteList || []) {
    if (!hasId(rec)) continue;
    if (!map.has(rec.id)) {
      map.set(rec.id, clone(rec));
      order.push(rec.id);
      continue;
    }
    map.set(rec.id, mergeRecord(map.get(rec.id), clone(rec)));
  }
  const list = order.map((id) => map.get(id));
  if (list.length && list.every((rec) => rec.setNumber != null && rec.startedAt == null)) {
    list.sort((a, b) => a.setNumber - b.setNumber || String(a.id).localeCompare(String(b.id)));
  }
  return list;
}

export function mergeRecord(local, remote) {
  if (!local || typeof local !== 'object') return remote && typeof remote === 'object' ? clone(remote) : {};
  if (!remote || typeof remote !== 'object') return clone(local);
  const localWinsTie = compareTime(local.updatedAt, remote.updatedAt) >= 0;
  const newer = localWinsTie ? local : remote;
  const older = localWinsTie ? remote : local;
  const out = { ...clone(older), ...clone(newer), id: local.id };
  const keys = new Set([...Object.keys(local || {}), ...Object.keys(remote || {})]);
  for (const key of keys) {
    const av = local?.[key];
    const bv = remote?.[key];
    if (Array.isArray(av) || Array.isArray(bv)) {
      const sample = [...(av || []), ...(bv || [])];
      if (sample.some(hasId)) out[key] = mergeRecordArrays(av || [], bv || []);
      else out[key] = clone(newer[key] ?? older[key] ?? []);
    }
  }
  if (Array.isArray(local?.aliases) || Array.isArray(remote?.aliases)) {
    out.aliases = [...new Set([...(local.aliases || []), ...(remote.aliases || [])].map((alias) => String(alias)))];
  }
  if (Array.isArray(local?.userAliases) || Array.isArray(remote?.userAliases)) {
    out.userAliases = [...new Set([...(local.userAliases || []), ...(remote.userAliases || [])].map((alias) => String(alias)))];
  }
  out.updatedAt = laterTimestamp(local.updatedAt, remote.updatedAt) || newer.updatedAt || older.updatedAt;
  return out;
}

/**
 * Merge two versioned Phalanx files before a write.
 * Collection files union records by id. The file envelope keeps the later updatedAt.
 */
function versionOf(doc) {
  const version = Number(doc?.version);
  return Number.isFinite(version) ? version : 0;
}

export function mergeDocs(local, remote) {
  if (!local) return { doc: clone(remote), conflicts: [], readonly: isFutureVersion(remote) };
  if (!remote) return { doc: clone(local), conflicts: [], readonly: isFutureVersion(local) };
  if (versionOf(local) > DATA_VERSION || versionOf(remote) > DATA_VERSION) {
    const keep = versionOf(remote) > versionOf(local) ? remote
      : versionOf(local) > versionOf(remote) ? local
        : (compareTime(local.updatedAt, remote.updatedAt) >= 0 ? local : remote);
    return { doc: clone(keep), conflicts: ['version'], readonly: true };
  }
  const conflicts = [];
  if (local.format && remote.format && local.format !== remote.format) conflicts.push('format');
  const localNewer = compareTime(local.updatedAt, remote.updatedAt) >= 0;
  const newer = localNewer ? local : remote;
  const doc = clone(newer);
  doc.format = local.format || remote.format;
  doc.version = Math.max(Number(local.version) || 1, Number(remote.version) || 1);
  doc.timezone = local.timezone || remote.timezone || doc.timezone;
  doc.updatedAt = laterTimestamp(local.updatedAt, remote.updatedAt) || doc.updatedAt;
  doc.records = mergeRecordArrays(
    Array.isArray(local.records) ? local.records : [],
    Array.isArray(remote.records) ? remote.records : [],
  );
  return { doc, conflicts, readonly: false };
}
