import { $$, storage } from './util.js';

const KEY = 'bnkc-theme-mode';
const listeners = new Set();
let media = null;

export function currentMode() {
  const raw = storage.get(KEY, 'system');
  return ['light', 'dark', 'system'].includes(raw) ? raw : 'system';
}

export function resolvedTheme() {
  const mode = currentMode();
  if (mode === 'system') {
    return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  }
  return mode;
}

function apply() {
  const theme = resolvedTheme();
  document.documentElement.setAttribute('data-theme', theme);
  document.documentElement.setAttribute('data-theme-mode', currentMode());
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'light' ? '#f5efe2' : '#0a0a0c');
  $$('[data-theme-mode-btn]').forEach((btn) => {
    btn.setAttribute('aria-pressed', btn.dataset.themeModeBtn === currentMode() ? 'true' : 'false');
  });
  listeners.forEach((fn) => fn(theme, currentMode()));
}

export function setThemeMode(mode) {
  if (!['light', 'dark', 'system'].includes(mode)) return;
  storage.set(KEY, mode);
  apply();
}

export function onThemeChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function initTheme() {
  media = window.matchMedia('(prefers-color-scheme: light)');
  media.addEventListener?.('change', () => { if (currentMode() === 'system') apply(); });
  $$('[data-theme-mode-btn]').forEach((btn) => {
    btn.addEventListener('click', () => setThemeMode(btn.dataset.themeModeBtn));
  });
  apply();
}
