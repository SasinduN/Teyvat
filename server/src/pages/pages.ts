/**
 * The public site's HTML, robots.txt, sitemap.xml (phase 8b) and llms.txt.
 *
 * Every page is the same `index.html` shell (the client renders the page),
 * but Express gives each its own status and `<head>`: a destination, tour,
 * experience or article gets its own title, description, canonical URL and
 * share tags from its row, so a link pasted into WhatsApp or Facebook
 * previews the right page. An unknown path, or a slug that isn't a published
 * row, is a 404. Nothing is cached: each request reads the row, so an admin's
 * edit shows in the very next response.
 *
 * Absolute URLs come from `PUBLIC_SITE_URL` (the request's origin when it
 * isn't set). Until `SITE_INDEXABLE=true`, search engines are kept out.
 */
import { Router, type Request, type Response } from 'express';

import { BRAND, BRAND_ASSETS, type Brand } from '../../../shared/brand';
import { DEFAULT_PALETTE, PALETTE_BACKGROUND_COLOR, PALETTE_THEME_COLOR, type Palette } from '../../../shared/palette';
import { DEFAULT_DEFAULT_MODE, type DefaultMode } from '../../../shared/default-mode';
import {
  contentTitle,
  CRUMB_NAMES,
  fixedTitle,
  homeDescription,
  homeTitle,
  metaDescription,
  PAGE_DESCRIPTIONS,
  PAGE_NAMES,
  type ContentKind,
  type PageName
} from '../../../shared/page-meta';
import { paths, TOUR_CATEGORY_PATH_SEGMENT } from '../../../shared/site-paths';
import { SLUG_PATTERN } from '../../../shared/content-schema';
import { escapeHtml } from '../../../shared/html';
import type { SiteConfig } from '../env';
import { legalSite, publishedLegalPages, type LegalSite } from '../legal';
import { LEGAL_PAGES } from '../../../shared/legal/document';
import { pool } from '../db';
import { describeForLog } from '../http';
import { DESCRIPTION_MAX, injectDefaultMode, injectHead, injectPalette, injectTextSize, renderHead, type PageEntity, type PageMeta } from './head';
import { NOT_PHONE_MEDIA, PHONE_MEDIA } from '../../../shared/phone-photos';
import { fullSrcSet, photoAlt, type PhotoSets } from '../../../shared/photo-assets';
import { photoResolver } from '../../../shared/public-photos';
import { DEFAULT_TEXT_SIZE, type TextSize } from '../../../shared/text-size';
import { NO_BUSINESS_DETAILS, type BusinessDetails } from '../../../shared/business';
import { loadPageSettings } from '../brand';
import { loadPhoneSrcSets } from '../media/phone-files';
import { loadPhotoSets } from '../media/photo-sets';
import { sendText } from '../compress';
import { loadContentPayload, siteFeatures } from '../routes/content';
import { accentFontPreload, firstScreen as loadFirstScreen, injectFirstScreen, type FirstScreen } from './first-screen';

type Resolved = { redirect: string } | { status: 200 | 404; meta: PageMeta; noindexHeader?: boolean };

/** A trail entry, a list entry: a name and a path on the site. */
type Named = { name: string; path: string };

/**
 * The pages that are a content row, by URL prefix. Table and column names are constants, never
 * from a request. `list`: the page that lists them (their breadcrumbs' middle step). `tails`:
 * what a description shorter than DESCRIPTION_MIN gains, each only what the page itself shows,
 * the first that keeps it within DESCRIPTION_MAX.
 */
const ROW_PAGES: ReadonlyArray<{
  prefix: string;
  table: 'destinations' | 'featured_experiences' | 'tours' | 'articles';
  sql: string;
  path: (id: string) => string;
  type: 'website' | 'article';
  kind: ContentKind;
  list: Named;
  tails: (name: string, brand: Brand) => string[];
}> = [
  {
    prefix: '/destinations/',
    table: 'destinations',
    sql: 'select name as title, short_description as description, image from public.destinations where id = $1 and published',
    path: paths.destination,
    type: 'website',
    kind: 'destination',
    list: { name: CRUMB_NAMES.destinations, path: paths.destinations },
    // The page's own "Plan a trip to <name>".
    tails: (name, brand) => [`Plan a trip to ${name}, Sri Lanka, with ${brand.name}.`, `Plan a trip to ${name}, Sri Lanka.`]
  },
  {
    prefix: '/experiences/',
    table: 'featured_experiences',
    sql: 'select title, description, image from public.featured_experiences where id = $1 and published',
    path: paths.experience,
    type: 'website',
    kind: 'experience',
    list: { name: CRUMB_NAMES.experiences, path: paths.experiences },
    // Its "Where It Happens" and "Enquire About This Experience".
    tails: (_name, brand) => [`Where it happens in Sri Lanka, and how to ask ${brand.name} about it.`, 'Where it happens in Sri Lanka.']
  },
  {
    prefix: '/tours/',
    table: 'tours',
    sql: 'select title, short_desc as description, image from public.tours where id = $1 and published',
    path: paths.tour,
    type: 'website',
    kind: 'tour',
    list: { name: CRUMB_NAMES.tours, path: paths.tours },
    // Its route and day-by-day, as /tours says, changeable.
    tails: (_name, brand) => [`A Sri Lanka route and day-by-day plan from ${brand.name}, which can change to suit you.`, 'A Sri Lanka route, day by day.']
  },
  {
    prefix: '/journal/',
    table: 'articles',
    sql: 'select title, snippet as description, image from public.articles where id = $1 and published',
    path: paths.article,
    type: 'article',
    kind: 'article',
    list: { name: CRUMB_NAMES.journal, path: paths.journal },
    tails: (_name, brand) => [`From the ${brand.name} journal of Sri Lanka travel guides.`, `From the ${brand.name} journal.`]
  }
];

/**
 * Who a tour suits, where a category names a kind of traveller. The other categories name a kind
 * of trip (beaches, wildlife, culture…), which isn't a `touristType`, so they're left out.
 */
export const TOURIST_TYPES: Readonly<Record<string, string>> = { family: 'Families', honeymoon: 'Couples' };

/**
 * A tour as a TouristTrip: its published categories' traveller types, and the published
 * destinations on its route, in order (a stop without a published destination is left out, as
 * the page doesn't link it either).
 */
async function tourEntity(id: string, row: { title: string; description: string | null }, image: string): Promise<PageEntity> {
  const { rows: categories } = await pool.query<{ id: string }>(
    `select c.id from public.tour_category_links l
       join public.tour_categories c on c.id = l.category_id and c.published
      where l.tour_id = $1
      order by l.position asc`,
    [id]
  );
  const { rows: stops } = await pool.query<{ id: string; name: string }>(
    `select d.id, d.name from public.tour_stops s
       join public.destinations d on d.id = s.destination_id and d.published
      where s.tour_id = $1
      order by s.position asc`,
    [id]
  );
  const seen = new Set<string>();
  const itinerary = stops.filter((stop) => !seen.has(stop.id) && seen.add(stop.id)).map((stop) => ({ name: stop.name, path: paths.destination(stop.id) }));
  return {
    type: 'TouristTrip',
    name: row.title,
    description: row.description,
    path: paths.tour(id),
    image,
    touristType: [...new Set(categories.map((c) => TOURIST_TYPES[c.id]).filter((t): t is string => Boolean(t)))],
    itinerary
  };
}

/** A destination as a TouristDestination: its map pin, and its published attractions (each a card on the page). */
async function destinationEntity(
  id: string,
  row: { title: string; description: string | null },
  image: string,
  sets: PhotoSets
): Promise<PageEntity> {
  const { rows: pins } = await pool.query<{ latitude: number; longitude: number }>(
    'select latitude, longitude from public.destinations where id = $1',
    [id]
  );
  const { rows: attractions } = await pool.query<{ id: string; name: string; short_description: string; latitude: number; longitude: number; image: string | null }>(
    `select id, name, short_description, latitude, longitude, image from public.attractions
      where destination_id = $1 and published
      order by sort_order asc, id asc`,
    [id]
  );
  const { resolvedPhoto } = photoResolver(sets);
  const pin = pins[0];
  return {
    type: 'TouristDestination',
    name: row.title,
    description: row.description,
    path: paths.destination(id),
    image,
    geo: pin ? { lat: Number(pin.latitude), lng: Number(pin.longitude) } : null,
    attractions: attractions.map((a) => ({
      name: a.name,
      description: a.short_description,
      path: paths.attraction(id, a.id),
      image: a.image ? resolvedPhoto(a.image) : null,
      geo: { lat: Number(a.latitude), lng: Number(a.longitude) }
    }))
  };
}

/** Descriptions shorter than this gain a tail (search results show about 120 to 160 characters). */
export const DESCRIPTION_MIN = 120;

/** `text`, ending a sentence, with the first tail that keeps it within DESCRIPTION_MAX; as it is when long enough. */
export function fillDescription(text: string, tails: readonly string[]): string {
  const line = text.replace(/\s+/g, ' ').trim();
  if (line.length >= DESCRIPTION_MIN) return line;
  const sentence = /[.!?…]$/.test(line) ? line : `${line}.`;
  for (const tail of tails) {
    const filled = `${sentence} ${tail}`;
    if (filled.length <= DESCRIPTION_MAX) return filled;
  }
  return line;
}

/** A fixed page's share image, and what the page calls that photo (its alt where it's shown). */
type FirstImage = { image: string; label: string };

/** The label column each table's cards and slides use as their photo's alt. Constants, never from a request. */
const LABEL_COLUMN = { hero_slides: 'title', destinations: 'name', featured_experiences: 'title', tours: 'title', articles: 'title' } as const;

/** The first published row's image in a table, for a fixed page's share image, with its row's label. */
async function firstImage(table: keyof typeof LABEL_COLUMN, where = 'published'): Promise<FirstImage | null> {
  const { rows } = await pool.query<{ id: string; image: string; label: string }>(
    `select id, image, ${LABEL_COLUMN[table]} as label from public.${table} where ${where} order by sort_order asc, id asc limit 1`
  );
  return rows[0] ? { image: photoResolver(await loadPhotoSets(pool)).publicPhoto(table, rows[0].id, rows[0].image), label: rows[0].label } : null;
}

const notFoundFor = (brand: Brand): Resolved => ({
  status: 404,
  meta: {
    title: fixedTitle('notFound', brand),
    description: PAGE_DESCRIPTIONS.notFound,
    path: null,
    image: null,
    type: 'website',
    noindex: true
  }
});

/** The fixed pages: [name (null: the home page), share image]. Their titles and descriptions are `shared/page-meta.ts`'s. */
const FIXED_PAGES: Record<string, () => Promise<[PageName | null, FirstImage | null]>> = {
  [paths.home]: async () => [null, await firstImage('hero_slides')],
  [paths.destinations]: async () => [
    'destinations',
    (await firstImage('destinations', 'published and featured')) ?? (await firstImage('destinations'))
  ],
  [paths.experiences]: async () => ['experiences', await firstImage('featured_experiences')],
  [paths.tours]: async () => ['tours', await firstImage('tours')],
  [paths.about]: async () => ['about', await firstImage('hero_slides')],
  [paths.explore]: async () => [
    'explore',
    (await firstImage('destinations', 'published and featured')) ?? (await firstImage('destinations'))
  ],
  [paths.plan]: async () => ['plan', await firstImage('hero_slides')],
  [paths.journal]: async () => ['journal', await firstImage('articles')],
  [paths.whenToGo]: async () => [
    'whenToGo',
    (await firstImage('destinations', 'published and featured')) ?? (await firstImage('destinations'))
  ],
  [paths.photoCredits]: async () => ['photoCredits', await firstImage('hero_slides')]
};

const isAdminPath = (path: string): boolean => path === '/admin' || path.startsWith('/admin/');

/** `/tours/category`: no page of its own (it 301s to /tours); each category is under it (0030). */
const TOUR_CATEGORY_ROOT = `${paths.tours}/${TOUR_CATEGORY_PATH_SEGMENT}`;
const TOUR_CATEGORY_PREFIX = `${TOUR_CATEGORY_ROOT}/`;

/** Published tours, in the site's order: all of them, or one category's. Names and links only. */
async function tourItems(categoryId?: string): Promise<Named[]> {
  const { rows } = categoryId
    ? await pool.query<{ id: string; title: string }>(
        `select t.id, t.title from public.tours t
           join public.tour_category_links l on l.tour_id = t.id
          where t.published and l.category_id = $1
          order by t.sort_order asc, t.id asc`,
        [categoryId]
      )
    : await pool.query<{ id: string; title: string }>('select id, title from public.tours where published order by sort_order asc, id asc');
  return rows.map((row) => ({ name: row.title, path: paths.tour(row.id) }));
}

/**
 * What a list page shows, in its order (`/api/content`'s: sort order, then id): an ItemList.
 * Table and column names are constants, never from a request.
 */
const LISTS: Partial<Record<string, () => Promise<Named[]>>> = {
  [paths.tours]: () => tourItems(),
  [paths.destinations]: () => rowItems('select id, name as title from public.destinations', paths.destination),
  [paths.experiences]: () => rowItems('select id, title from public.featured_experiences', paths.experience),
  [paths.journal]: () => rowItems('select id, title from public.articles', paths.article)
};

async function rowItems(select: string, path: (id: string) => string): Promise<Named[]> {
  const { rows } = await pool.query<{ id: string; title: string }>(`${select} where published order by sort_order asc, id asc`);
  return rows.map((row) => ({ name: row.title, path: path(row.id) }));
}

/** The share image's alt text: the photo's own, or `fallback` for one the catalogue doesn't describe. */
const altFor = (image: string | null, sets: PhotoSets, fallback: string): string | undefined =>
  image ? (photoAlt(image, sets) ?? fallback) : undefined;

/**
 * A tour category's page: its heading as the title, its short intro as the description,
 * its photo to share, the breadcrumbs (Home, Tours, the category) and its tours. A 404
 * for an unknown or unpublished id.
 */
async function tourCategoryPage(slug: string, brand: Brand): Promise<Resolved> {
  if (!SLUG_PATTERN.test(slug)) return notFoundFor(brand);
  const { rows } = await pool.query<{ name: string; heading: string; short_intro: string; image: string | null }>(
    'select name, heading, short_intro, image from public.tour_categories where id = $1 and published',
    [slug]
  );
  const row = rows[0];
  if (!row) return notFoundFor(brand);
  const items = await tourItems(slug);
  const sets = await loadPhotoSets(pool);
  // The photo the page shows (`GET /api/content`): a seed photo becomes its verified one.
  const image = row.image ? photoResolver(sets).publicPhoto('tour_categories', slug, row.image) : null;
  return {
    status: 200,
    meta: {
      title: contentTitle('tourCategory', row.heading, brand),
      // Its tours, as the page lists them, when the intro is short.
      description: fillDescription(
        row.short_intro,
        items.length
          ? [
              `${items.length} ${items.length === 1 ? 'tour' : 'tours'} from ${brand.name}; each can change to suit you.`,
              `${items.length} ${items.length === 1 ? 'tour' : 'tours'} to start from.`
            ]
          : []
      ),
      path: paths.tourCategory(slug),
      image,
      imageAlt: altFor(image, sets, row.heading),
      type: 'website',
      breadcrumbs: [
        { name: CRUMB_NAMES.home, path: paths.home },
        { name: CRUMB_NAMES.tours, path: paths.tours },
        { name: row.name, path: paths.tourCategory(slug) }
      ],
      itemList: items
    }
  };
}

/**
 * Pages whose header (PageHero, or the home page's first slide) shows their share
 * image: the same first row, in the same order, that the page picks from
 * /api/content, so the photo can be preloaded with the HTML. About (the second
 * slide) is not one. `browser-preload` checks each against the photo on screen.
 */
const HERO_IS_SHARE_IMAGE: ReadonlySet<string> = new Set([
  paths.home, paths.destinations, paths.explore, paths.whenToGo, paths.tours, paths.journal,
  paths.experiences, paths.plan, paths.photoCredits, paths.wishlist, paths.privacy, paths.terms
]);

export function heroIsShareImage(path: string): boolean {
  // A tour category's header is its photo too (under /tours/, like a tour's).
  return HERO_IS_SHARE_IMAGE.has(path) || ROW_PAGES.some((page) => path.startsWith(page.prefix));
}

/** What a path is: a page (with its status and tags), or a redirect. */
export async function resolvePage(
  path: string,
  query: URLSearchParams,
  features = { bookings: false },
  brand: Brand = BRAND,
  legal: LegalSite = legalSite()
): Promise<Resolved> {
  const notFound = () => notFoundFor(brand);
  const fixedMeta = (name: PageName): Pick<PageMeta, 'title' | 'description'> => ({
    title: fixedTitle(name, brand),
    description: metaDescription(name) ?? homeDescription(brand)
  });

  // Old links, already in WhatsApp chats: /?tour=<id> and /?destination=<id>.
  if (path === paths.home) {
    const tour = query.get('tour');
    if (tour) return { redirect: paths.tour(tour) };
    const destination = query.get('destination');
    if (destination) return { redirect: paths.destination(destination) };
  }

  const fixed = FIXED_PAGES[path];
  if (fixed) {
    const [name, first] = await fixed();
    const image = first?.image ?? null;
    const title = name ? fixedTitle(name, brand) : homeTitle(brand);
    const description = (name && metaDescription(name)) || homeDescription(brand);
    // Every page below home: its breadcrumbs (as PageHero shows them); a list page, an ItemList too.
    const crumbs = name ? { breadcrumbs: [{ name: CRUMB_NAMES.home, path: paths.home }, { name: CRUMB_NAMES[name as keyof typeof CRUMB_NAMES], path }] } : {};
    const list = LISTS[path];
    const structured = { ...crumbs, ...(list ? { itemList: await list() } : {}) };
    // The photo's own alt text, else what the page calls it (a slide's title, a card's name).
    const imageAlt = altFor(image, await loadPhotoSets(pool), first?.label ?? brand.name);
    // A filtered list (/destinations?category=…) is the same page: the canonical path has no query.
    return { status: 200, meta: { title, description, path, image, imageAlt, type: 'website', ...structured } };
  }

  // Tour categories (0030), before the tours' own /tours/<id>.
  if (path === TOUR_CATEGORY_ROOT) return { redirect: paths.tours };
  if (path.startsWith(TOUR_CATEGORY_PREFIX)) return tourCategoryPage(path.slice(TOUR_CATEGORY_PREFIX.length), brand);

  for (const page of ROW_PAGES) {
    if (!path.startsWith(page.prefix)) continue;
    const slug = path.slice(page.prefix.length);
    if (!SLUG_PATTERN.test(slug)) return notFound();
    const { rows } = await pool.query<{ title: string; description: string | null; image: string }>(page.sql, [slug]);
    const row = rows[0];
    if (!row) return notFound();
    const sets = await loadPhotoSets(pool);
    const image = photoResolver(sets).publicPhoto(page.table, slug, row.image);
    const entity =
      page.kind === 'tour'
        ? await tourEntity(slug, row, image)
        : page.kind === 'destination'
          ? await destinationEntity(slug, row, image, sets)
          : undefined;
    return {
      status: 200,
      meta: {
        title: contentTitle(page.kind, row.title, brand),
        description: fillDescription(row.description ?? '', page.tails(row.title, brand)),
        path: page.path(slug),
        image,
        imageAlt: altFor(image, sets, row.title),
        type: page.type,
        // As the page's own breadcrumbs: Home, its list, the row.
        breadcrumbs: [{ name: CRUMB_NAMES.home, path: paths.home }, page.list, { name: row.title, path: page.path(slug) }],
        ...(entity ? { entity } : {})
      }
    };
  }

  // The legal pages: finished, a page like any other; a draft, readable but never indexed; hidden, a 404.
  const legalPage = LEGAL_PAGES.find((id) => path === paths[id]);
  if (legalPage) {
    const state = legal.state[legalPage];
    if (state === 'hidden') return notFound();
    const first = await firstImage('hero_slides');
    const image = first?.image ?? null;
    if (state === 'draft') {
      return { status: 200, noindexHeader: true, meta: { ...fixedMeta(legalPage), path: null, image, type: 'website', noindex: true } };
    }
    return {
      status: 200,
      meta: {
        ...fixedMeta(legalPage),
        path,
        image,
        imageAlt: altFor(image, await loadPhotoSets(pool), first?.label ?? brand.name),
        type: 'website',
        breadcrumbs: [{ name: CRUMB_NAMES.home, path: paths.home }, { name: CRUMB_NAMES[legalPage], path }]
      }
    };
  }

  // Booking requests (BOOKINGS_ENABLED): a private form, never indexed or in the sitemap; off, a 404.
  if (path === paths.booking) {
    if (!features.bookings) return notFound();
    return {
      status: 200,
      noindexHeader: true,
      meta: { ...fixedMeta('booking'), path: null, image: null, type: 'website', noindex: true }
    };
  }

  // Reached only from newsletter emails: a page, but never indexed or in the sitemap.
  if (path === paths.unsubscribe) {
    return {
      status: 200,
      noindexHeader: true,
      meta: { ...fixedMeta('unsubscribe'), path: null, image: null, type: 'website', noindex: true }
    };
  }

  // Different for every visitor and kept in their browser: a page, but never indexed or in the sitemap.
  if (path === paths.wishlist) {
    return {
      status: 200,
      noindexHeader: true,
      // Its header is the first slide; noindex, so only the preload uses this.
      meta: { ...fixedMeta('wishlist'), path: null, image: (await firstImage('hero_slides'))?.image ?? null, type: 'website', noindex: true }
    };
  }

  if (isAdminPath(path)) {
    return {
      status: 200,
      noindexHeader: true,
      meta: { ...fixedMeta('admin'), path: null, image: null, type: 'website', noindex: true }
    };
  }

  return notFound();
}

/**
 * `/site.webmanifest`: what a phone uses when someone adds the site to their
 * home screen. A plain website (`display: browser`), no service worker.
 */
export function webManifest(brand: Brand, palette: Palette = DEFAULT_PALETTE): Record<string, unknown> {
  return {
    name: brand.name,
    short_name: brand.shortName,
    description: brand.tagline,
    start_url: '/',
    scope: '/',
    display: 'browser',
    // The browser's bar follows the admin's colour theme.
    theme_color: PALETTE_THEME_COLOR[palette],
    background_color: PALETTE_BACKGROUND_COLOR[palette],
    icons: brand.manifestIcons
  };
}

/** Where absolute URLs point: PUBLIC_SITE_URL, or this request's own origin. */
function originOf(req: Request, site: SiteConfig): string {
  return site.url ?? `${req.protocol}://${req.get('host')}`;
}

/** The link-preview crawlers robots.txt still lets in while the site isn't indexable. */
const PREVIEW_CRAWLERS = [
  'facebookexternalhit',
  'Facebot',
  'Twitterbot',
  'LinkedInBot',
  'WhatsApp',
  'Slackbot-LinkExpanding',
  'TelegramBot',
  'Discordbot'
];

export function robotsTxt(origin: string, indexable: boolean): string {
  if (indexable) {
    return ['User-agent: *', 'Disallow: /admin', 'Disallow: /api/', '', `Sitemap: ${origin}/sitemap.xml`, ''].join('\n');
  }
  return [
    '# Not open to search engines yet: SITE_INDEXABLE is not true.',
    'User-agent: *',
    'Disallow: /',
    '',
    '# Link previews (WhatsApp, Facebook, X, LinkedIn, Slack, Telegram, Discord)',
    '# may still read pages, so shared links show the right preview. Every page',
    '# also carries <meta name="robots" content="noindex">.',
    ...PREVIEW_CRAWLERS.map((agent) => `User-agent: ${agent}`),
    'Disallow: /admin',
    'Disallow: /api/',
    ''
  ].join('\n');
}

/**
 * When this server started: each deploy starts it, so it stands for the fixed pages' last change
 * in the sitemap (their text ships with the code). Rows use their own `updated_at`.
 */
const STARTED_ON = new Date().toISOString().slice(0, 10);

/** Every published page, for the sitemap: the fixed pages, then each row's, each with its `<lastmod>`. */
export async function sitemapXml(origin: string, deployedOn = STARTED_ON, legal: LegalSite = legalSite()): Promise<string> {
  const tables = [
    ['destinations', paths.destination],
    ['featured_experiences', paths.experience],
    ['tours', paths.tour],
    ['tour_categories', paths.tourCategory],
    ['articles', paths.article]
  ] as const;
  const entries: { loc: string; lastmod?: string }[] = Object.keys(FIXED_PAGES).map((path) => ({ loc: origin + path, lastmod: deployedOn }));
  // The finished legal pages, each with its text's own date.
  for (const page of publishedLegalPages(legal)) entries.push({ loc: origin + paths[page], lastmod: legal.text[page](BRAND).updated });
  for (const [table, path] of tables) {
    const { rows } = await pool.query<{ id: string; updated_at: Date }>(
      `select id, updated_at from public.${table} where published order by sort_order asc, id asc`
    );
    for (const row of rows) {
      entries.push({ loc: origin + path(row.id), lastmod: row.updated_at.toISOString().slice(0, 10) });
    }
  }
  const urls = entries.map(
    ({ loc, lastmod }) =>
      `  <url><loc>${escapeHtml(loc)}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ''}</url>`
  );
  return ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">', ...urls, '</urlset>', ''].join('\n');
}

/**
 * Text from a row, made safe for one Markdown list item: one line, and the
 * characters that would start a link, emphasis, code or HTML escaped. (The
 * sitemap escapes for XML; this file is Markdown, so it escapes for that.)
 */
export function markdownText(value: string): string {
  return value.replace(/\s+/g, ' ').trim().replace(/[\\`*_[\]()<>#!|]/g, '\\$&');
}

/**
 * `llms.txt` (llmstxt.org): what the site is, for language models, in
 * Markdown. The fixed pages, then every **published** destination,
 * experience, tour and article, each a link with its one-line description.
 * Built per request from the rows, so it's never stale; never the admin,
 * the API, drafts, settings or enquiries.
 */
export async function llmsTxt(origin: string, brand: Brand = BRAND, legal: LegalSite = legalSite()): Promise<string> {
  const item = (name: string, path: string, description: string | null) =>
    `- [${markdownText(name)}](${origin}${path})${description ? `: ${markdownText(description)}` : ''}`;
  const fixed = [
    item('Home', paths.home, homeDescription(brand)),
    ...(['explore', 'destinations', 'experiences', 'tours', 'plan', 'whenToGo', 'journal', 'about', 'photoCredits'] as const).map(
      (name) => item(PAGE_NAMES[name], paths[name], PAGE_DESCRIPTIONS[name])
    ),
    ...publishedLegalPages(legal).map((name) => item(PAGE_NAMES[name], paths[name], PAGE_DESCRIPTIONS[name]))
  ];
  // Table and column names are constants, never from a request.
  const sections = [
    { heading: 'Destinations', sql: 'select id, name as title, short_description as description from public.destinations', path: paths.destination },
    { heading: 'Experiences', sql: 'select id, title, description from public.featured_experiences', path: paths.experience },
    { heading: 'Tours', sql: 'select id, title, short_desc as description from public.tours', path: paths.tour },
    { heading: 'Tour categories', sql: 'select id, name as title, short_intro as description from public.tour_categories', path: paths.tourCategory },
    { heading: 'Journal', sql: 'select id, title, snippet as description from public.articles', path: paths.article }
  ] as const;
  // The tagline ends a sentence: a full stop only if it has none of its own.
  const tagline = /[.!?]$/.test(brand.tagline) ? brand.tagline : `${brand.tagline}.`;
  const lines = [`# ${markdownText(brand.name)}`, '', `> ${markdownText(`${tagline} ${homeDescription(brand)}`)}`, '', '## Pages', '', ...fixed];
  for (const section of sections) {
    const { rows } = await pool.query<{ id: string; title: string; description: string | null }>(
      `${section.sql} where published order by sort_order asc, id asc`
    );
    if (rows.length === 0) continue;
    lines.push('', `## ${section.heading}`, '', ...rows.map((row) => item(row.title, section.path(row.id), row.description)));
  }
  return [...lines, ''].join('\n');
}

/**
 * `robots.txt`, `sitemap.xml`, `llms.txt`, and every other GET that reaches it (after the
 * API and the static files): the page shell with that page's status and head.
 */
export function pagesRouter(options: {
  template: string;
  site: SiteConfig;
  bookings?: boolean;
  legal?: LegalSite;
  metaPixelId?: string | null;
  /** The server-rendered first screen (`./first-screen.ts`); none, and every page renders in the browser. */
  firstScreen?: FirstScreen;
  /** The accent font's address (`accentFont`), preloaded with a first screen that uses it. */
  accentFont?: string | null;
}): Router {
  const { template, site } = options;
  const features = { bookings: options.bookings === true };
  const legal = options.legal ?? legalSite();
  const firstScreen = options.firstScreen ?? loadFirstScreen('');
  const contentFeatures = siteFeatures({ bookings: features.bookings, legal, metaPixelId: options.metaPixelId });
  const router = Router();

  router.get('/robots.txt', (req, res) => {
    res.set('Cache-Control', 'no-cache').type('text/plain').send(robotsTxt(originOf(req, site), site.indexable));
  });

  router.get('/sitemap.xml', async (req, res, next) => {
    if (!site.indexable) {
      res.status(404).set('Cache-Control', 'no-cache').type('text/plain').send('Not found\n');
      return;
    }
    try {
      res.set('Cache-Control', 'no-cache').type('application/xml').send(await sitemapXml(originOf(req, site), STARTED_ON, legal));
    } catch (error) {
      next(error);
    }
  });

  // Like the sitemap: only once the site is open to search engines.
  router.get('/llms.txt', async (req, res, next) => {
    if (!site.indexable) {
      res.status(404).set('Cache-Control', 'no-cache').type('text/plain').send('Not found\n');
      return;
    }
    try {
      const { brand } = await loadPageSettings();
      res.set('Cache-Control', 'no-cache').type('text/markdown').send(await llmsTxt(originOf(req, site), brand, legal));
    } catch (error) {
      next(error);
    }
  });

  // Browsers and crawlers ask for /favicon.ico whatever the page links: the brand's file.
  router.get('/favicon.ico', (_req, res) => {
    res.redirect(301, BRAND_ASSETS.favicon);
  });

  // The web manifest: the brand's names and icon, per request like everything here.
  router.get('/site.webmanifest', async (_req, res, next) => {
    try {
      const { brand, palette } = await loadPageSettings();
      res.set('Cache-Control', 'no-cache').type('application/manifest+json').send(JSON.stringify(webManifest(brand, palette)));
    } catch (error) {
      next(error);
    }
  });

  router.use(async (req: Request, res: Response, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      next();
      return;
    }
    const [path, search = ''] = req.originalUrl.split('?');

    // /tours/ is /tours. Leading slashes collapse too, so "//host/" can't become a redirect off-site.
    if (path !== '/' && path.endsWith('/')) {
      const target = `/${path.replace(/^\/+|\/+$/g, '')}`;
      res.redirect(301, search ? `${target}?${search}` : target);
      return;
    }

    const origin = originOf(req, site);
    // What the page cost on the server, in ms: the Server-Timing header (Lighthouse and DevTools show it).
    const timing: string[] = [];
    const since = (name: string, start: number) => timing.push(`${name};dur=${(performance.now() - start).toFixed(1)}`);
    let started = performance.now();
    let resolved: Resolved;
    let textSize: TextSize = DEFAULT_TEXT_SIZE;
    let palette: Palette = DEFAULT_PALETTE;
    let defaultMode: DefaultMode = DEFAULT_DEFAULT_MODE;
    let brand: Brand = BRAND;
    let business: BusinessDetails = NO_BUSINESS_DETAILS;
    try {
      ({ brand, textSize, palette, defaultMode, business } = await loadPageSettings());
      resolved = await resolvePage(path, new URLSearchParams(search), features, brand, legal);
    } catch (error) {
      // The database is down: still send the shell (it shows its own error),
      // with the default head, and a status that says try again.
      console.error(`[pages] couldn't resolve a page: ${describeForLog(error)}`);
      res.status(503).set('Cache-Control', 'no-cache').type('html');
      const meta: PageMeta = { title: homeTitle(BRAND), description: homeDescription(BRAND), path: null, image: null, type: 'website', noindex: true };
      res.send(injectHead(template, renderHead(meta, { origin, indexable: false, brand: BRAND })));
      return;
    }

    since('db', started);
    if ('redirect' in resolved) {
      res.redirect(301, resolved.redirect);
      return;
    }
    if (resolved.noindexHeader) res.set('X-Robots-Tag', 'noindex');
    let head = renderHead(resolved.meta, { origin, indexable: site.indexable, brand, business });
    // Every public page renders from /api/content, which otherwise starts only once
    // the JS has loaded and run. Same URL, mode and credentials as the app's fetch,
    // so the browser hands that fetch this response. The admin doesn't read it.
    if (!isAdminPath(path)) head += '\n<link rel="preload" href="/api/content" as="fetch" crossorigin>';
    // The header's photo otherwise waits for the JS, the content API and the
    // page chunk. The same srcset and sizes as the header (fullWidth, 100vw), so
    // it is fetched once: a phone gets the small file here too, not the 1280 px
    // one as well. Only where the header shows the share image (heroIsShareImage).
    if (heroIsShareImage(path) && resolved.status === 200 && resolved.meta.image) {
      const { image } = resolved.meta;
      const [sets, phone] = await Promise.all([loadPhotoSets(pool), loadPhoneSrcSets(pool, image)]);
      const srcSet = fullSrcSet(image, sets);
      const responsive = srcSet ? ` imagesrcset="${escapeHtml(srcSet)}" imagesizes="100vw"` : '';
      // A photo with phone files: one preload each side of 768 px, as TravelImage's <picture> chooses.
      const media = phone[image] ? ` media="${NOT_PHONE_MEDIA}"` : '';
      if (phone[image]) head += `\n<link rel="preload" as="image" media="${PHONE_MEDIA}" imagesrcset="${escapeHtml(phone[image])}" imagesizes="100vw" fetchpriority="high">`;
      head += `\n<link rel="preload" as="image" href="${escapeHtml(image)}"${media}${responsive} fetchpriority="high">`;
    }
    // The first screen in the HTML (home only for now): the same content /api/content sends,
    // drawn by the app's own components. Any failure sends the empty shell, as before.
    let markup: string | null = null;
    if (resolved.status === 200 && (await firstScreen.covers(path))) {
      try {
        started = performance.now();
        const payload = await loadContentPayload(contentFeatures);
        since('content', started);
        started = performance.now();
        markup = await firstScreen.render(path, payload);
        since('render', started);
      } catch (error) {
        console.error(`[pages] couldn't load the first screen's content: ${describeForLog(error)}`);
      }
    }
    if (markup) head += accentFontPreload(markup, options.accentFont ?? null);
    let html = injectDefaultMode(injectPalette(injectTextSize(injectHead(template, head), textSize), palette), defaultMode);
    if (markup) html = injectFirstScreen(html, markup);
    res.status(resolved.status).set('Cache-Control', 'no-cache').set('Server-Timing', timing.join(', '));
    await sendText(req, res, html, 'html');
  });

  return router;
}
