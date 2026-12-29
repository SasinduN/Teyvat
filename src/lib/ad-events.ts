/**
 * "This happened", for the ad measurement. The forms only say so; whether anything is sent, and
 * to whom, is decided by `AdTracking`, which is only on the page when a pixel is configured and
 * only passes it on after consent. Names only: an event never carries what the visitor typed.
 */
export type AdEvent =
  /** An enquiry was saved. */
  | 'Lead'
  /** WhatsApp was opened. */
  | 'Contact'
  /** A tour booking request was saved. */
  | 'Schedule';

export const AD_EVENT = 'site:ad-event';

export const announceAdEvent = (name: AdEvent): void => void window.dispatchEvent(new CustomEvent<AdEvent>(AD_EVENT, { detail: name }));
