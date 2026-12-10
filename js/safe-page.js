import { runSafeReset } from './safe-reset.js';

const status = document.querySelector('#safe-status');

try {
  await runSafeReset();
  if (status) status.textContent = 'Cleared the saved copy. Opening Phalanx…';
  location.replace(new URL('./', location.href).href);
} catch {
  if (status) status.textContent = 'The saved copy could not be cleared. Open this page in a new tab.';
}
