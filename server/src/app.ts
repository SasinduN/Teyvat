/**
 * The Express application: `/api/*` plus the built client, on one origin.
 *
 * One origin is the whole point of collapsing this into a single service. The
 * browser fetches `/api/content` from the same host it loaded the page from, so
 * there is no CORS configuration anywhere, and the session cookie can be
 * `SameSite=Strict` without a cross-site exemption.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import express, { type Express } from 'express';

import { API_ROUTES } from '../../shared/api';
import { sameOrigin } from './auth/middleware';
import { canonicalHost } from './canonical-host';
import { bookingsEnabled, metaPixelId, isProduction, notifyConfig, siteConfig, type SiteConfig } from './env';
import { createNotifier, OFF, resendSender, type Notifier } from './inquiries/notify';
import { loadBrand } from './brand';
import { legalSite, type LegalSite } from './legal';
import { errorHandler, sendError } from './http';
import { mediaFromEnv, type MediaConfig } from './media/media';
import { adminRouter } from './routes/admin';
import { authRouter } from './routes/auth';
import { bookingsRouter } from './routes/bookings';
import { contentRouter } from './routes/content';
import { healthRouter } from './routes/health';
import { imageCreditsRouter } from './routes/image-credits';
import { inquiriesRouter } from './routes/inquiries';
import { newsletterRouter } from './routes/newsletter';
import { legalRouter } from './routes/legal';
import { mediaRouter } from './routes/media';
import { pagesRouter } from './pages/pages';
import { accentFont, firstScreen } from './pages/first-screen';
import { securityHeaders } from './security-headers';

/**
 * Resolved from the repo root rather than from `import.meta.url`, because the
 * server is bundled to `server/dist/index.js` and `dist/` sits two levels up
 * from there — but only in the built layout. Anchoring on the root keeps the
 * path the same whether this runs from source via tsx or from the bundle.
 */
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const CLIENT_DIST = join(REPO_ROOT, 'dist');
const CLIENT_INDEX = join(CLIENT_DIST, 'index.html');
/** The server-rendered first screen, built with the client (`scripts/build-server.mjs`). */
const FIRST_SCREEN_RENDERER = join(CLIENT_DIST, '.ssr', 'first-screen.js');

export interface AppOptions {
  /**
   * Where uploads go. Defaults to R2 from the environment, or `null` (uploads
   * off, 503 on the routes that need them) when R2 isn't configured. Tests
   * pass a memory store, or `null`.
   */
  media?: MediaConfig | null;
  /**
   * New-enquiry emails. Defaults to Resend from the environment, or off when
   * it isn't configured. Tests pass a notifier with a fake sender.
   */
  notifier?: Notifier;
  /**
   * The public origin and whether search engines may index the site.
   * Defaults to `PUBLIC_SITE_URL` and `SITE_INDEXABLE`; tests pass their own.
   */
  site?: SiteConfig;
  /** Booking requests on or off. Defaults to `BOOKINGS_ENABLED`; tests pass their own. */
  bookings?: boolean;
  /** The legal pages' texts and states. Defaults to `shared/legal/`, drafts hidden in production; tests pass their own. */
  legal?: LegalSite;
  /** The Meta Pixel's ID, or null for none. Defaults to `META_PIXEL_ID`; tests pass their own. */
  metaPixelId?: string | null;
  /**
   * The origin every page request on another host is sent to with a 301
   * (`canonical-host.ts`). Defaults to `PUBLIC_SITE_URL`, the same origin as the
   * canonical links and the sitemap. Separate from `site`, because tests give
   * `site` a URL and then fetch pages from 127.0.0.1; null turns it off.
   */
  canonicalOrigin?: string | null;
}

export function createApp(options: AppOptions = {}): Express {
  const app = express();

  app.locals.media = options.media === undefined ? mediaFromEnv() : options.media;
  app.locals.bookings = options.bookings ?? bookingsEnabled;
  const legal = options.legal ?? legalSite();
  app.locals.legal = legal;
  // The pixel waits for the privacy policy: `hidden` is production without a finished one.
  const pixel = options.metaPixelId === undefined ? metaPixelId : options.metaPixelId;
  if (pixel && legal.state.privacy === 'hidden') console.warn('[ads] ad tracking is off: META_PIXEL_ID is set, but the privacy policy is not published yet.');
  app.locals.metaPixelId = pixel && legal.state.privacy !== 'hidden' ? pixel : null;
  app.locals.notifier =
    options.notifier ??
    (notifyConfig
      ? createNotifier(resendSender(notifyConfig), { siteUrl: notifyConfig.siteUrl, brand: () => loadBrand() })
      : OFF);

  /**
   * Railway terminates TLS at its edge and forwards over HTTP. Without this,
   * Express sees an http request and refuses to set `Secure` cookies, and
   * `req.ip` is the proxy rather than the caller. The sign-in throttle counts
   * failures per `req.ip`, so if this ever resolved to the proxy, "20 per IP"
   * would become a site-wide lockout. README § Security says how to check.
   */
  app.set('trust proxy', 1);

  // No `X-Powered-By: Express`. Free, and there is no reason to advertise it.
  app.disable('x-powered-by');

  // CSP, nosniff, framing, referrer and HSTS on every response.
  app.use(securityHeaders(app.locals.media as MediaConfig | null, Boolean(app.locals.metaPixelId)));

  // www and *.up.railway.app pages: a 301 to PUBLIC_SITE_URL. Never /api (the healthcheck).
  app.use(canonicalHost(options.canonicalOrigin === undefined ? siteConfig.url : options.canonicalOrigin));

  app.use(express.json({ limit: '100kb' }));

  /* ------------------------------------------------------------------- api */

  // Before every router: refuses a cross-origin POST/PUT/PATCH/DELETE.
  app.use('/api', sameOrigin);

  app.use('/api', healthRouter);
  app.use('/api', contentRouter);
  app.use('/api', legalRouter);
  app.use('/api', newsletterRouter);
  app.use('/api', authRouter);
  // Before the admin router, which would otherwise run requireAdmin a second
  // time for every /api/admin/media and /api/admin/inquiries request.
  app.use('/api', inquiriesRouter);
  app.use('/api', bookingsRouter);
  app.use('/api', mediaRouter);
  app.use('/api', imageCreditsRouter);
  app.use('/api', adminRouter);

  /**
   * Unknown `/api/*` must be a JSON 404, not the SPA shell. Falling through to
   * `index.html` would hand a fetch() caller 200 and a page of HTML, which
   * surfaces as a JSON parse error a long way from the actual typo.
   */
  app.use('/api', (_req, res) => {
    sendError(res, 'not_found', 'No such endpoint.');
  });

  /* ---------------------------------------------------------------- client */

  if (existsSync(CLIENT_INDEX)) {
    /**
     * Vite content-hashes everything under `/assets`, so those are immutable
     * and cached for a year. `index.html` is the opposite: it names the hashed
     * bundles, so a cached copy would keep pointing at files a deploy has
     * already replaced.
     */
    app.use(
      '/assets',
      (req, res, next) => {
        res.vary('Accept-Encoding');
        // Only Vite's flat JS/CSS files; never construct a path from arbitrary URLs.
        if (!/^\/[\w.-]+\.(js|css)$/.test(req.path) || !req.acceptsEncodings('gzip')) return next();
        const compressed = join(CLIENT_DIST, 'assets', `${req.path.slice(1)}.gz`);
        if (!existsSync(compressed)) return next();
        res.set('Content-Encoding', 'gzip').set('Cache-Control', 'public, max-age=31536000, immutable');
        res.type(req.path.endsWith('.css') ? 'text/css' : 'text/javascript');
        res.sendFile(compressed);
      },
      express.static(join(CLIENT_DIST, 'assets'), {
        immutable: true,
        maxAge: '1y'
      })
    );

    app.use(express.static(CLIENT_DIST, { index: false, maxAge: '1h' }));

    /**
     * Every other GET: robots.txt, sitemap.xml, and the page shell with that
     * page's own status and <head> (server/src/pages/pages.ts). Registered as
     * middleware rather than a `'*'` route because Express 5 moved to
     * path-to-regexp v8, where a bare `*` is no longer a valid pattern.
     *
     * The shell is read once: a deploy replaces the process, and with it the
     * file. It is sent `no-cache`, since it names the hashed bundles.
     */
    app.use(
      pagesRouter({
        template: readFileSync(CLIENT_INDEX, 'utf8'),
        site: options.site ?? siteConfig,
        bookings: app.locals.bookings as boolean,
        legal: app.locals.legal as LegalSite,
        metaPixelId: app.locals.metaPixelId as string | null,
        firstScreen: firstScreen(FIRST_SCREEN_RENDERER),
        accentFont: accentFont(CLIENT_DIST)
      })
    );
  } else if (isProduction) {
    // In production a missing bundle means the build step did not run. Say so
    // once at boot instead of serving 404s that look like a routing bug.
    console.error(
      `[api] no client build at ${CLIENT_DIST}. ` +
        'Run `npm run build` before starting, or check the Railway build command.'
    );
  } else {
    console.log(
      `[api] no client build at ${CLIENT_DIST} — serving ${API_ROUTES.content} only.\n` +
        '      In development the client is served by Vite on :5173, which ' +
        'proxies /api here.'
    );
  }

  app.use(errorHandler);

  return app;
}
