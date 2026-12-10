const claimed = new Set();

function keyFor(kind, id) {
  return `${kind}:${id}`;
}

/** Claim a save. A second claim for the same kind and id is a no-op. */
export function claimSave(kind, id) {
  if (!id) return false;
  const key = keyFor(kind, id);
  if (claimed.has(key)) return false;
  claimed.add(key);
  return true;
}

export function hasClaim(kind, id) {
  return Boolean(id) && claimed.has(keyFor(kind, id));
}

export function releaseSave(kind, id) {
  if (!id) return;
  claimed.delete(keyFor(kind, id));
}

/** Run fn once per kind and id. A thrown error releases the claim so a retry can save. */
export async function saveOnce(kind, id, fn) {
  if (!claimSave(kind, id)) return { saved: false, value: null };
  try {
    const value = await fn();
    return { saved: true, value };
  } catch (error) {
    releaseSave(kind, id);
    throw error;
  }
}

export function importSaveKey(parsedSessions) {
  const keys = (parsedSessions || []).map((session) => (
    session?.externalKey || `${session?.startedAt || ''}|${session?.name || ''}`
  ));
  keys.sort();
  return keys.join('\n') || 'empty';
}

export function resetSaves() {
  claimed.clear();
}
