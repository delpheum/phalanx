const PATTERN = [180, 90, 180, 90, 320];
const ICON = new URL('../icons/icon-192.png', import.meta.url).href;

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

export async function restAlert() {
  try {
    navigator.vibrate?.(PATTERN);
  } catch {
    // Vibration is a bonus. The notification still goes out.
  }
  const title = 'Rest is over';
  const options = {
    body: 'Next set is ready.',
    tag: 'phalanx-rest',
    renotify: true,
    icon: ICON,
    vibrate: PATTERN,
  };
  try {
    const registration = await navigator.serviceWorker?.ready;
    if (registration?.showNotification && Notification.permission === 'granted') {
      await registration.showNotification(title, options);
      return;
    }
  } catch {
    // Fall through to a page notification.
  }
  try {
    if ('Notification' in window && Notification.permission === 'granted') new Notification(title, options);
  } catch {
    // The workout is still on screen. The timer text is the fallback.
  }
}

export async function scheduleRestNotification(endMs) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  if (typeof TimestampTrigger !== 'function' || !navigator.serviceWorker) return;
  try {
    const registration = await navigator.serviceWorker.ready;
    await registration.showNotification('Rest is over', {
      body: 'Next set is ready.',
      tag: 'phalanx-rest-scheduled',
      showTrigger: new TimestampTrigger(endMs),
    });
  } catch {
    // Timestamp triggers are not on every Chrome build. The clock check still fires.
  }
}

export async function clearScheduledRest() {
  try {
    const registration = await navigator.serviceWorker?.ready;
    const notes = await registration?.getNotifications?.({ tag: 'phalanx-rest-scheduled' });
    for (const note of notes || []) note.close();
  } catch {
    // Nothing to close.
  }
}
