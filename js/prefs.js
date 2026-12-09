import { displayUnit } from './units.js';

export function applySettings(settings) {
  const theme = settings?.theme || 'system';
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.dataset.big = settings?.bigText === false ? '0' : '1';
  const light = theme === 'light' || (theme === 'system' && window.matchMedia('(prefers-color-scheme: light)').matches);
  root.style.colorScheme = theme === 'system' ? 'light dark' : (light ? 'light' : 'dark');
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', light ? '#f4f1ea' : '#12130f');
}

export function unitLabel(settings) {
  return displayUnit(settings);
}

export function downloadBlob(filename, text, type) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
