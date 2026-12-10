import { applyFrameGuard } from './frame.js';
import { wantsSafeMode } from './safe-reset.js';

if (wantsSafeMode(location.href)) {
  location.replace(new URL('./safe.html', location.href).href);
} else if (!applyFrameGuard(window, document)) {
  await import('./app.js');
}
