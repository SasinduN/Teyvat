import { useSyncExternalStore } from 'react';
import { adsAllowedOn } from '@shared/ad-tracking';

/**
 * The visitor's answer about advertising cookies (the Meta Pixel), in this browser only. No
 * answer means no: nothing loads from Meta before "accepted" (`meta-pixel.ts`).
 */
const KEY = 'site:consent:v1';
export type ConsentChoice = 'accepted' | 'declined';

interface ConsentState {
  choice: ConsentChoice | null;
  /** "Cookie settings" was pressed: the banner is up again, whatever the answer was. */
  reopened: boolean;
}

function read(): ConsentChoice | null {
  try {
    const choice = JSON.parse(window.localStorage.getItem(KEY) ?? 'null')?.choice;
    return choice === 'accepted' || choice === 'declined' ? choice : null;
  } catch {
    return null;
  }
}

let state: ConsentState | null = null;
const listeners = new Set<() => void>();
const current = (): ConsentState => (state ??= { choice: read(), reopened: false });
function set(next: ConsentState): void {
  state = next;
  listeners.forEach((listener) => listener());
}

export const consentChoice = (): ConsentChoice | null => current().choice;

export function chooseConsent(choice: ConsentChoice): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ choice, at: new Date().toISOString() }));
  } catch {
    // Storage blocked: the answer holds until the page is reloaded, then we ask again.
  }
  set({ choice, reopened: false });
}

export const openConsentSettings = (): void => set({ ...current(), reopened: true });

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  // Another tab's answer.
  const onStorage = (event: StorageEvent) => {
    if (event.key === KEY || event.key === null) set({ choice: read(), reopened: false });
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

export const useConsent = (): ConsentState => useSyncExternalStore(subscribe, current);

/**
 * Whether this document may ever run the pixel. A page loaded in the admin or on the
 * unsubscribe page keeps its strict CSP for as long as it's open, and Meta also records the
 * referrer: coming straight from one of those would pass its address on.
 */
const LANDING = window.location.pathname;
export function adsPossible(): boolean {
  if (!adsAllowedOn(LANDING)) return false;
  try {
    const from = new URL(document.referrer);
    return from.origin !== window.location.origin || adsAllowedOn(from.pathname);
  } catch {
    return true; // no referrer
  }
}
