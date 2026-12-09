let sentinel = null;

export async function acquireWake() {
  if (!('wakeLock' in navigator)) return false;
  try {
    sentinel = await navigator.wakeLock.request('screen');
    return true;
  } catch {
    return false;
  }
}

export async function releaseWake() {
  try {
    await sentinel?.release();
  } catch {
    // Already released when the page was hidden.
  }
  sentinel = null;
}
