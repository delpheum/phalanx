const TRANSIENT_STATUS = new Set([408, 429, 500, 502, 503, 504]);
const TRANSIENT_REASONS = new Set([
  'rateLimitExceeded',
  'userRateLimitExceeded',
  'sharingRateLimitExceeded',
  'backendError',
  'backendErrorRetry',
]);

export function parseGoogleError(raw) {
  const text = String(raw || '').trim();
  if (!text) return { message: '', reason: '' };
  try {
    const body = JSON.parse(text);
    const error = body?.error;
    if (!error) return { message: text.slice(0, 240), reason: '' };
    if (typeof error === 'string') return { message: error.slice(0, 240), reason: '' };
    const reason = error.errors?.[0]?.reason || error.status || '';
    const message = error.message || error.errors?.[0]?.message || '';
    return { message: String(message).slice(0, 240), reason: String(reason) };
  } catch {
    return { message: text.slice(0, 240), reason: '' };
  }
}

export function isTransientFailure(error) {
  if (!error) return false;
  if (error.reason === 'timeout' || error.reason === 'network') return true;
  if (error.name === 'AbortError' || error.name === 'TypeError') return true;
  if (TRANSIENT_REASONS.has(error.reason)) return true;
  return TRANSIENT_STATUS.has(Number(error.status));
}

export function backoffMs(attempt) {
  const step = Number(attempt) || 0;
  return Math.min(8000, 500 * (2 ** step));
}

/** Where a resumable upload should continue after a 308 Range header. */
export function nextOffsetFromRange(rangeHeader) {
  const match = /bytes=(\d+)-(\d+)/i.exec(String(rangeHeader || ''));
  if (!match) return 0;
  return Number(match[2]) + 1;
}

export function explainSyncFailure(error, { online = true } = {}) {
  const status = Number(error?.status);
  const reason = error?.reason || '';
  const google = error?.googleMessage || parseGoogleError(error?.detail).message;
  const detail = google ? ` ${google}` : '';
  if (online === false || reason === 'offline') {
    return {
      title: 'You are offline',
      text: 'Workouts are saved on this phone. Sync waits until the network is back.',
      signIn: false,
      retry: true,
    };
  }
  if (!status && (reason === 'network' || reason === 'timeout' || /failed to fetch|network|timed out|abort/i.test(error?.message || ''))) {
    return {
      title: 'Drive sync was interrupted',
      text: 'The upload to Google Drive did not finish. This often happens when the phone screen locks or the signal drops. Workouts stay on this phone. Leave the screen on and retry.',
      signIn: false,
      retry: true,
    };
  }
  if (status === 401 || reason === 'authError' || reason === 'invalidCredentials' || reason === 'unauthorized') {
    return {
      title: 'Sign in again',
      text: `Google sign-in expired or was missing.${detail} Workouts stay on this phone.`.replace(/\s+/g, ' ').trim(),
      signIn: true,
      retry: true,
    };
  }
  if (status === 403 && TRANSIENT_REASONS.has(reason)) {
    return {
      title: 'Drive is busy',
      text: `Google Drive asked Phalanx to slow down (403 ${reason}).${detail} Workouts stay on this phone.`,
      signIn: false,
      retry: true,
    };
  }
  if (status === 403 || reason === 'insufficientPermissions' || reason === 'forbidden' || reason === 'accessNotConfigured') {
    return {
      title: 'Drive did not allow the save',
      text: `Google Drive refused the save (403${reason ? ` ${reason}` : ''}).${detail} Sign in again if Drive access was removed. Workouts stay on this phone.`,
      signIn: true,
      retry: true,
    };
  }
  if (status === 404) {
    return {
      title: 'Drive file was missing',
      text: `Google Drive could not find a file from an earlier sync (404).${detail} Retry creates it again. Workouts stay on this phone.`,
      signIn: false,
      retry: true,
    };
  }
  if (status) {
    return {
      title: 'Drive sync did not finish',
      text: `Google Drive returned HTTP ${status}${reason ? ` (${reason})` : ''}.${detail} Workouts stay on this phone.`,
      signIn: false,
      retry: true,
    };
  }
  const message = error?.message || 'Drive sync did not finish.';
  return {
    title: 'Drive sync did not finish',
    text: `${message} Workouts stay on this phone.`,
    signIn: false,
    retry: true,
  };
}

/**
 * @param {(attempt: number) => Promise<any>} task
 * @param {{ attempts?: number, wait?: (ms: number, attempt: number) => void | Promise<void> }} [options]
 */
export async function retryTransient(task, { attempts = 4, wait = () => {} } = {}) {
  let last;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await task(attempt);
    } catch (error) {
      last = error;
      if (!isTransientFailure(error) || attempt === attempts - 1) throw error;
      await wait(backoffMs(attempt), attempt);
    }
  }
  throw last;
}
