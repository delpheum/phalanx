/**
 * True when this window is inside another page. A cross-origin parent counts as framed.
 * @param {any} win
 */
export function isFramed(win) {
  try {
    return Boolean(win) && win.top !== win.self;
  } catch {
    return true;
  }
}

/**
 * Stop the app from rendering inside a frame. Returns true when the page is framed.
 * @param {any} win
 * @param {any} doc
 */
export function applyFrameGuard(win, doc) {
  if (!isFramed(win)) return false;
  doc.documentElement.classList.add('framed');
  const app = doc.getElementById('app');
  if (!app) return true;
  app.replaceChildren();
  const notice = doc.createElement('p');
  notice.className = 'frame-notice';
  const link = doc.createElement('a');
  link.href = win.location?.href || './';
  link.target = '_top';
  link.rel = 'noopener';
  link.textContent = 'Open Phalanx';
  notice.append('Phalanx will not run inside another site. ', link, ' in its own tab.');
  app.append(notice);
  return true;
}
