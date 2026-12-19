/**
 * Saving and loading. Everything stays in this browser (chrome.storage.local): no account, no server.
 * When the extension's pages are opened outside Chrome (tests, previews), localStorage is used instead.
 */
import { normalizeState, type State } from './model.ts';

const KEY = 'ascend:v1';
const hasChrome = typeof chrome !== 'undefined' && !!chrome.storage?.local;

export async function loadState(): Promise<State> {
  try {
    if (hasChrome) return normalizeState((await chrome.storage.local.get(KEY))[KEY]);
    const raw = globalThis.localStorage?.getItem(KEY);
    return normalizeState(raw ? JSON.parse(raw) : null);
  } catch {
    return normalizeState(null);
  }
}

export async function saveState(state: State): Promise<void> {
  if (hasChrome) await chrome.storage.local.set({ [KEY]: state });
  else globalThis.localStorage?.setItem(KEY, JSON.stringify(state));
}

/** Calls `fn` when another page of the extension (the popup, the week tab) changes the data. */
export function onExternalChange(fn: () => void): void {
  if (hasChrome) chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && KEY in changes) fn(); });
  else globalThis.addEventListener?.('storage', (e) => { if ((e as StorageEvent).key === KEY) fn(); });
}
