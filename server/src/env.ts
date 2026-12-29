/**
 * Validated configuration, resolved once at boot.
 *
 * Fails fast and loudly: a service that starts with a missing DATABASE_URL and
 * then 500s on every request is far harder to diagnose than one that refuses to
 * start and says which variable is wrong.
 */
import '../../shared/load-env';

import { z } from 'zod';

const schema = z.object({
  /**
   * Deployed: set this as a Railway variable *reference* to the Postgres
   * service's own DATABASE_URL, so it resolves to the internal
   * `*.railway.internal` host and database traffic stays on the private
   * network. Local: the public proxy URL from `.env`.
   */
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),

  /**
   * Railway injects PORT, so this default only applies locally. 8081 rather
   * than 8080 because 8080 is a common default for a local Apache/XAMPP
   * install. Must match the Vite dev proxy target in vite.config.ts.
   */
  PORT: z.coerce.number().int().positive().default(8081),

  NODE_ENV: z.enum(['development', 'production', 'test']).default('development')
});

const parsed = schema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid environment:\n');
  for (const issue of parsed.error.issues) {
    console.error(`  ${issue.path.join('.') || '(root)'}: ${issue.message}`);
  }
  console.error(
    '\nLocal runs read .env from the project root. On Railway these come from\n' +
      "the service's Variables tab."
  );
  process.exit(1);
}

export const env = parsed.data;

export const isProduction = env.NODE_ENV === 'production';

/* ------------------------------------------------------------------ R2 */

export interface R2Config {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  /** `https://…` with no trailing slash. Object URLs are `${publicBaseUrl}/${key}`. */
  publicBaseUrl: string;
}

const R2_VARIABLES = [
  'R2_ACCOUNT_ID',
  'R2_ACCESS_KEY_ID',
  'R2_SECRET_ACCESS_KEY',
  'R2_BUCKET',
  'R2_PUBLIC_BASE_URL'
] as const;

/** Trailing slashes off, so `https://x.r2.dev` and `https://x.r2.dev/` agree. */
export function normaliseBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

/**
 * Image uploads are optional. All five variables set: uploads on. None set:
 * off, quietly. Some set, or a base URL that isn't https: off, with one
 * warning naming the problem. Never an exit: a typo in an image setting must
 * not take the whole site down with it.
 */
export function readR2Config(source: NodeJS.ProcessEnv): R2Config | null {
  const values = R2_VARIABLES.map((name) => source[name]?.trim() ?? '');
  const missing = R2_VARIABLES.filter((_, i) => !values[i]);

  if (missing.length === R2_VARIABLES.length) return null;

  if (missing.length > 0) {
    console.warn(
      `[media] image uploads are off: ${missing.join(', ')} ${missing.length === 1 ? 'is' : 'are'} not set.`
    );
    return null;
  }

  const [accountId, accessKeyId, secretAccessKey, bucket, rawBase] = values;
  const publicBaseUrl = normaliseBaseUrl(rawBase);
  if (!/^https:\/\/[^\s/]+/.test(publicBaseUrl)) {
    console.warn('[media] image uploads are off: R2_PUBLIC_BASE_URL must start with https://.');
    return null;
  }

  return { accountId, accessKeyId, secretAccessKey, bucket, publicBaseUrl };
}

export const r2Config = readR2Config(process.env);

/**
 * R2_PREVIOUS_PUBLIC_BASE_URL: the base R2 had before a move (an `r2.dev` address),
 * still allowed for images while it's set (docs/runbooks/move-r2-to-client.md).
 * Optional; not one of the five. Anything but an https:// URL is ignored, with a warning.
 */
export function readPreviousR2Base(source: NodeJS.ProcessEnv): string | null {
  const raw = source.R2_PREVIOUS_PUBLIC_BASE_URL?.trim();
  if (!raw) return null;
  const base = normaliseBaseUrl(raw);
  if (!/^https:\/\/[^\s/]+/.test(base)) {
    console.warn('[media] R2_PREVIOUS_PUBLIC_BASE_URL is ignored: it must start with https://.');
    return null;
  }
  return base;
}

export const previousR2Base = readPreviousR2Base(process.env);

/* --------------------------------------------------------------- the site */

export interface SiteConfig {
  /**
   * The public origin (`PUBLIC_SITE_URL`, e.g. `https://www.example.com`). Every
   * absolute URL the server writes comes from it: canonical links, `og:url`,
   * a relative `og:image`, the sitemap, the enquiry email's link. Null when
   * unset (local runs): the request's own origin is used instead.
   */
  url: string | null;
  /**
   * `SITE_INDEXABLE=true` opens the site to search engines. Anything else
   * (the default) keeps them out: robots.txt disallows everything, every page
   * says noindex, and there is no sitemap. Set at launch.
   */
  indexable: boolean;
}

/** `PUBLIC_SITE_URL` as an https origin, or null (unset, or not one). */
export function readSiteUrl(source: NodeJS.ProcessEnv): string | null {
  const raw = source.PUBLIC_SITE_URL?.trim() ?? '';
  if (!raw) return null;
  let url: URL | null = null;
  try {
    url = new URL(raw);
  } catch {
    // Not a URL at all: refused below.
  }
  if (!url || url.protocol !== 'https:' || url.pathname !== '/' || url.search || url.hash) {
    console.warn('[site] PUBLIC_SITE_URL is ignored: it must be an https:// origin with no path, e.g. https://example.com.');
    return null;
  }
  return url.origin;
}

export function readSiteConfig(source: NodeJS.ProcessEnv): SiteConfig {
  const url = readSiteUrl(source);
  if (!url && source.NODE_ENV === 'production') {
    console.warn("[site] PUBLIC_SITE_URL is not set: canonical links and share tags use each request's host.");
  }
  return { url, indexable: source.SITE_INDEXABLE?.trim().toLowerCase() === 'true' };
}

export const siteConfig = readSiteConfig(process.env);

/* --------------------------------------------------------------- bookings */

/**
 * `BOOKINGS_ENABLED=true` turns booking requests on: /booking, its API, the
 * "Book a Trip" link and "Book This Tour". Anything else (the default) keeps
 * them off: those pages and routes are 404s and the admin page says so.
 * Migration 0014 creates the tables either way.
 */
export function readBookingsEnabled(source: NodeJS.ProcessEnv): boolean {
  return source.BOOKINGS_ENABLED?.trim().toLowerCase() === 'true';
}

export const bookingsEnabled = readBookingsEnabled(process.env);

/* ------------------------------------------------------------ ad tracking */

/**
 * `META_PIXEL_ID`: the Meta Pixel's ID, digits only. Unset: no pixel, no consent banner, and a
 * CSP without Meta. Anything else that isn't an ID: the same, with a warning; never an exit.
 */
export function readMetaPixelId(source: NodeJS.ProcessEnv): string | null {
  const raw = source.META_PIXEL_ID?.trim() ?? '';
  if (!raw) return null;
  if (!/^\d{6,20}$/.test(raw)) {
    console.warn('[ads] ad tracking is off: META_PIXEL_ID must be the pixel ID, 6 to 20 digits.');
    return null;
  }
  return raw;
}

export const metaPixelId = readMetaPixelId(process.env);

/* ------------------------------------------------------------ notifications */

export interface NotifyConfig {
  resendApiKey: string;
  /** Who gets the alerts: one address or more, never empty. */
  to: string[];
  from: string;
  /** For the link in the email. Optional: without it the email just names the page. */
  siteUrl: string | null;
}

/**
 * Resend's test sender. Until a domain is verified, Resend only delivers mail
 * from it to the address the Resend account was created with. A bare address:
 * the brand's name goes in front when the email is sent (`emailSender`).
 */
export const RESEND_TEST_SENDER = 'onboarding@resend.dev';

/** `name@example.com`, or `Name <name@example.com>`. */
const EMAIL_ADDRESS = /^(?:[^<>,]*<)?([^\s@<>,"]+@[^\s@<>,"]+\.[^\s@<>,".]+)(>)?$/;

/**
 * NOTIFY_EMAIL_TO's addresses, separated by commas, without repeats. One that isn't an
 * address is left out with a warning that gives its position, never the text itself: the
 * logs hold no addresses, not even mistyped ones.
 */
export function readNotifyRecipients(raw: string): string[] {
  const parts = raw.split(',').map((part) => part.trim());
  const found = new Map<string, string>();
  parts.forEach((part, i) => {
    if (!part) return; // a trailing or doubled comma
    const match = EMAIL_ADDRESS.exec(part);
    if (!match || part.includes('<') !== Boolean(match[2])) {
      console.warn(`[notify] NOTIFY_EMAIL_TO: address ${i + 1} of ${parts.length} is not a valid email address; it gets no emails.`);
      return;
    }
    const key = match[1].toLowerCase();
    if (!found.has(key)) found.set(key, part);
  });
  return [...found.values()];
}

/**
 * New-enquiry emails are optional, like image uploads. RESEND_API_KEY and
 * NOTIFY_EMAIL_TO together turn them on; one without the other turns them off
 * with a warning, and so does a NOTIFY_EMAIL_TO with no valid address. NOTIFY_EMAIL_FROM defaults to Resend's test sender.
 */
export function readNotifyConfig(source: NodeJS.ProcessEnv): NotifyConfig | null {
  const resendApiKey = source.RESEND_API_KEY?.trim() ?? '';
  const rawTo = source.NOTIFY_EMAIL_TO?.trim() ?? '';

  if (!resendApiKey && !rawTo) return null;
  if (!resendApiKey || !rawTo) {
    console.warn(
      `[notify] new-enquiry emails are off: ${!resendApiKey ? 'RESEND_API_KEY' : 'NOTIFY_EMAIL_TO'} is not set.`
    );
    return null;
  }

  const to = readNotifyRecipients(rawTo);
  if (to.length === 0) {
    console.warn('[notify] new-enquiry emails are off: NOTIFY_EMAIL_TO has no valid address.');
    return null;
  }

  const siteUrl = readSiteUrl(source);

  return {
    resendApiKey,
    to,
    from: source.NOTIFY_EMAIL_FROM?.trim() || RESEND_TEST_SENDER,
    siteUrl
  };
}

export const notifyConfig = readNotifyConfig(process.env);
