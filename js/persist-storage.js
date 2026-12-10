/**
 * Ask the phone to keep IndexedDB. Never throws. A refusal is reported by the caller.
 * @param {any} [storage]
 */
export async function requestPersistentStorage(storage = globalThis.navigator?.storage) {
  if (!storage || typeof storage.persisted !== 'function' || typeof storage.persist !== 'function') {
    return { kept: false, refused: false, unsupported: true };
  }
  try {
    if (await storage.persisted()) return { kept: true, refused: false, unsupported: false };
    const granted = await storage.persist();
    return { kept: Boolean(granted), refused: !granted, unsupported: false };
  } catch {
    return { kept: false, refused: true, unsupported: false };
  }
}

export function storageLabel(result) {
  return result?.kept ? 'Storage: kept' : 'Storage: may be cleared by the phone';
}

let loggedRefusal = false;

/**
 * @param {any} [storage]
 * @param {(error: Error) => void | Promise<void>} [log]
 */
export async function ensurePersistentStorage(storage, log) {
  const result = await requestPersistentStorage(storage);
  if (result.refused && !loggedRefusal) {
    loggedRefusal = true;
    await log?.(new Error('The phone refused to keep Phalanx storage.'));
  }
  return result;
}
