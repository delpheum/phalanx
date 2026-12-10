export const SCREEN_FALLBACK = {
  title: 'This screen could not be opened.',
  text: 'Your workouts are still on this phone.',
  action: 'Back to home',
  hash: '#/',
};

/** Run a screen render. A throw becomes a fallback instead of a blank page. */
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

/** Window error and unhandled rejection, beside each other. AbortError stays quiet. */
export function installErrorHandlers(target, { onError, onRejection } = {}) {
  target.addEventListener('error', (event) => {
    const error = event?.error || event;
    if (error?.name === 'AbortError') return;
    onError?.(error);
  });
  target.addEventListener('unhandledrejection', (event) => {
    const reason = event?.reason;
    if (reason?.name === 'AbortError') return;
    onRejection?.(reason);
  });
}
