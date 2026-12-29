import { adsAllowedOn, META_SCRIPT_ORIGIN } from '@shared/ad-tracking';
import type { AdEvent } from './ad-events';
import { consentChoice } from './consent';

/**
 * The Meta Pixel. Meta's snippet is an inline script; this is the same queue in our own bundle,
 * so the CSP stays free of inline scripts. Only `fbevents.js` comes from Meta, and only after
 * the visitor accepts.
 *
 * What it's told: an event's name. No parameters, and no name, email or phone ("advanced
 * matching") anywhere. Meta itself adds the page's address and its own cookies.
 */
interface Fbq {
  (...args: unknown[]): void;
  callMethod?: (...args: unknown[]) => void;
  queue: unknown[][];
  push: Fbq;
  loaded: boolean;
  version: string;
  disablePushState: boolean;
}
declare global {
  interface Window {
    fbq?: Fbq;
    _fbq?: Fbq;
  }
}

let started: string | null = null;

export function startPixel(id: string): void {
  if (started || consentChoice() !== 'accepted') return;
  started = id;
  const fbq = ((...args: unknown[]) => {
    if (fbq.callMethod) fbq.callMethod(...args);
    else fbq.queue.push(args);
  }) as Fbq;
  Object.assign(fbq, { push: fbq, loaded: true, version: '2.0', queue: [] });
  // Ours are sent from the router; Meta's own would count every page twice.
  fbq.disablePushState = true;
  window.fbq = window._fbq = fbq;

  // Off: the automatic events, which send button texts and page metadata.
  fbq('set', 'autoConfig', false, id);
  fbq('init', id);

  const script = document.createElement('script');
  script.async = true;
  script.src = `${META_SCRIPT_ORIGIN}/en_US/fbevents.js`;
  document.head.append(script);
}

export function trackPixel(event: AdEvent | 'PageView'): void {
  if (!started || consentChoice() !== 'accepted' || !adsAllowedOn(window.location.pathname)) return;
  window.fbq?.('trackSingle', started, event);
}

/** After "Decline": Meta's cookies on this site go, and a page that already runs its script starts afresh without it. */
export function stopPixel(): void {
  const labels = window.location.hostname.split('.');
  const domains = ['', ...labels.map((_, i) => `; domain=.${labels.slice(i).join('.')}`)];
  for (const name of ['_fbp', '_fbc']) for (const domain of domains) document.cookie = `${name}=; path=/; max-age=0${domain}`;
  if (started) window.location.reload();
}
