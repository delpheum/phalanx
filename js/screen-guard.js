export const SCREEN_FALLBACK = {
  title: 'This screen could not be opened.',
  text: 'Your workouts are still on this phone.',
  action: 'Back to home',
  hash: '#/',
};

/**
 * Run a screen render. A throw becomes a fallback instead of a blank page.
 * @param {() => Promise<void> | void} render
 * @param {{ log?: (error: Error) => Promise<void> | void }} [hooks]
 */
export async function runScreen(render, { log } = {}) {
  try {
    await render();
    return { ok: true, fallback: null, error: null };
  } catch (error) {
    try {
      await log?.(error);
    } catch {
      // Logging must not hide the fallback.
    }
    return { ok: false, fallback: SCREEN_FALLBACK, error };
  }
}

/**
 * Window error and unhandled rejection, beside each other. AbortError stays quiet.
 * @param {{ addEventListener: (type: string, listener: (event: any) => void) => void }} target
 * @param {{ onError?: (error: Error) => void, onRejection?: (reason: Error) => void }} [hooks]
 */
export function installErrorHandlers(target, { onError, onRejection } = {}) {
  target.addEventListener('error', (event) => {
    const info = /** @type {ErrorEvent} */ (event);
    const error = info?.error || event;
    if (error?.name === 'AbortError') return;
    onError?.(error);
  });
  target.addEventListener('unhandledrejection', (event) => {
    const info = /** @type {PromiseRejectionEvent} */ (event);
    const reason = info?.reason;
    if (reason?.name === 'AbortError') return;
    onRejection?.(reason);
  });
}
