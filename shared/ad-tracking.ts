/**
 * Where the Meta Pixel may run, for the server (the CSP) and the client (the loader): never in
 * the admin, and never on the unsubscribe page, whose address holds the subscriber's token
 * (Meta always records the page's address).
 */
import { paths } from './site-paths';

const NEVER = ['/admin', paths.unsubscribe, '/api'];

export function adsAllowedOn(path: string): boolean {
  const clean = path.toLowerCase();
  return !NEVER.some((base) => clean === base || clean.startsWith(`${base}/`));
}

/** The pixel's script, and where its events go. The only Meta hosts the CSP ever allows. */
export const META_SCRIPT_ORIGIN = 'https://connect.facebook.net';
export const META_EVENTS_ORIGIN = 'https://www.facebook.com';
