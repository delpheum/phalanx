const PATTERN = [180, 90, 180, 90, 320];
const ICON = new URL('../icons/icon-192.png', import.meta.url).href;

export const REST_OVER_TAG = 'phalanx-rest';
export const REST_TIMER_TAG = 'phalanx-rest-timer';
export const REST_SCHEDULED_TAG = 'phalanx-rest-scheduled';

export function formatRestClock(seconds) {
  const value = Math.max(0, Math.ceil(Number(seconds) || 0));
  return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, '0')}`;
}

export function restCountdownBody(seconds) {
  return `${formatRestClock(seconds)} remaining`;
}

/** @param {{ visibilityState?: string } | null | undefined} [doc] */
export function appScreenOpen(doc = globalThis.document) {
  return Boolean(doc && doc.visibilityState === 'visible');
}

export async function enableRestAlerts() {
  if (!('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'granted') return 'granted';
  if (Notification.permission === 'denied') return 'denied';
  try {
    return await Notification.requestPermission();
  } catch {
    return 'denied';
  }
}

export function playRestTone(kind) {
  const Ctx = typeof window !== 'undefined' ? (window.AudioContext || window.webkitAudioContext) : null;
  if (!kind || kind === 'none' || !Ctx) return;
  const ctx = new Ctx();
  const now = ctx.currentTime;
  const notes = kind === 'chime' ? [523, 659, 784] : [660, 880];
  notes.forEach((freq, index) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    const start = now + index * 0.14;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.07, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.16);
    osc.connect(gain).connect(ctx.destination);
    osc.start(start);
    osc.stop(start + 0.18);
  });
  setTimeout(() => ctx.close?.(), 800);
}

async function registration() {
  try {
    return await navigator.serviceWorker?.ready;
  } catch {
    return null;
  }
}

async function showTagged(title, options) {
  try {
    const ready = await registration();
    if (ready?.showNotification && Notification.permission === 'granted') {
      await ready.showNotification(title, options);
      return true;
    }
  } catch {
    // Fall through to a page notification.
  }
  try {
    if ('Notification' in window && Notification.permission === 'granted') {
      new Notification(title, options);
      return true;
    }
  } catch {
    // The workout clock is the fallback.
  }
  return false;
}

async function closeTagged(tags) {
  const wanted = new Set(tags);
  try {
    const ready = await registration();
    const notes = await ready?.getNotifications?.();
    for (const note of notes || []) {
      if (wanted.has(note.tag)) note.close();
    }
  } catch {
    // Nothing to close.
  }
}

export async function showRestCountdown(seconds) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  await showTagged('Rest', {
    body: restCountdownBody(seconds),
    tag: REST_TIMER_TAG,
    silent: true,
    renotify: false,
    requireInteraction: true,
    icon: ICON,
  });
}

export async function clearRestCountdown() {
  await closeTagged([REST_TIMER_TAG]);
}

export async function closeRestOverNotification() {
  await closeTagged([REST_OVER_TAG, REST_SCHEDULED_TAG]);
}

export async function closeRestNotifications() {
  await closeTagged([REST_TIMER_TAG, REST_OVER_TAG, REST_SCHEDULED_TAG]);
}

export async function restAlert(settings = {}, { visible = appScreenOpen() } = {}) {
  await clearRestCountdown();
  if (settings.restVibrate !== false) {
    try {
      navigator.vibrate?.(PATTERN);
    } catch {
      // Vibration is a bonus. The notification still goes out when the screen is hidden.
    }
  }
  if (settings.restSound && settings.restSound !== 'none') playRestTone(settings.restSound);
  if (visible) {
    await closeRestOverNotification();
    return;
  }
  await showTagged('Rest is over', {
    body: 'Next set is ready.',
    tag: REST_OVER_TAG,
    renotify: true,
    icon: ICON,
    vibrate: PATTERN,
  });
}

export async function scheduleRestNotification(endMs) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  if (typeof TimestampTrigger !== 'function' || !navigator.serviceWorker) return;
  try {
    const ready = await navigator.serviceWorker.ready;
    await ready.showNotification('Rest is over', {
      body: 'Next set is ready.',
      tag: REST_SCHEDULED_TAG,
      showTrigger: new TimestampTrigger(endMs),
    });
  } catch {
    // Timestamp triggers are not on every Chrome build. The clock check still fires.
  }
}

export async function clearScheduledRest() {
  await closeTagged([REST_SCHEDULED_TAG, REST_TIMER_TAG]);
}
