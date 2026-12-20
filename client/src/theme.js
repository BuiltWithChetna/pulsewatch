import { useSyncExternalStore } from 'react';

const STORAGE_KEY = 'pulsewatch-theme';
const systemDark = window.matchMedia('(prefers-color-scheme: dark)');
const listeners = new Set();

/** The theme picked by the user, or the system's as long as they have not picked one. */
function currentTheme() {
  return localStorage.getItem(STORAGE_KEY) ?? (systemDark.matches ? 'dark' : 'light');
}

function apply() {
  document.documentElement.dataset.theme = currentTheme();
  listeners.forEach((listener) => listener());
}

/** Call before the first render, so the page never flashes in the wrong theme. */
export function initTheme() {
  apply();
  systemDark.addEventListener('change', apply);
}

export function toggleTheme() {
  localStorage.setItem(STORAGE_KEY, currentTheme() === 'dark' ? 'light' : 'dark');
  apply();
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useTheme() {
  return useSyncExternalStore(subscribe, currentTheme);
}
