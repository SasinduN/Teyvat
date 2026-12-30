// Must be first: points the server at the test database, or refuses to run.
import './test-db';

/**
 * The legal pages (`/privacy`, `/terms`; `server/src/legal.ts`). While a text has a question
 * for the client left, production doesn't have that page at all; finished, it's a page like any
 * other. And the privacy text's periods are the ones the sweep really uses.
 */
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { after, before, describe, test } from 'node:test';

import { BRAND } from '../../shared/brand';
import { CONFIRM_MARKER, isComplete, openQuestions, type LegalText } from '../../shared/legal/document';
import { privacyText } from '../../shared/legal/privacy';
import { termsText } from '../../shared/legal/terms';
import type { SiteContentPayload } from '../../shared/api';
import { createApp } from '../src/app';
import { CLOSED_INQUIRY_RETENTION, ENDED_BOOKING_RETENTION, OPEN_RETENTION, SPAM_INQUIRY_RETENTION } from '../src/auth/sweep';
import { pool } from '../src/db';
import { legalSite } from '../src/legal';
import { assertConnectedToTestDatabase, listen, migrateTestDatabase, resetContent, type RunningApp } from './helpers';
import { HOOK_TIMEOUT } from './timeouts';

const ROOT = resolve(import.meta.dirname, '..', '..');
const built = existsSync(join(ROOT, 'dist', 'index.html'));
const SITE = 'https://example.test';
const PAGES = ['privacy', 'terms'] as const;

/** A text as it will be once every question is answered. */
const answered = (text: LegalText): LegalText => (brand) => {
  const doc = text(brand);
  return { ...doc, updated: '2027-01-15', sections: doc.sections.map((s) => ({ ...s, blocks: s.blocks.map((b) => (typeof b === 'object' && 'confirm' in b ? 'Answered.' : b)) })) };
};

describe('when a legal text is finished', () => {
  const base: LegalText = () => ({ updated: '2027-01-01', intro: 'x', sections: [{ id: 'a', heading: 'A', blocks: ['Text.', { list: ['One.'] }] }] });
  test('a question, or the marker typed anywhere in the text, keeps it a draft', () => {
    assert.equal(isComplete(base(BRAND)), true);
    for (const block of [{ confirm: 'What?' }, `Fees: ${CONFIRM_MARKER}`, { list: [`${CONFIRM_MARKER} fees`] }]) {
      const doc = base(BRAND);
      doc.sections[0].blocks.push(block);
      assert.equal(isComplete(doc), false, JSON.stringify(block));
      const text: LegalText = () => doc;
      assert.equal(legalSite({ text: { terms: text }, showDrafts: false }).state.terms, 'hidden', 'production');
      assert.equal(legalSite({ text: { terms: text }, showDrafts: true }).state.terms, 'draft', 'elsewhere');
    }
    assert.equal(legalSite({ text: { terms: base }, showDrafts: false }).state.terms, 'published');
  });

  test('every open question is one the client can answer: a plain question', () => {
    for (const text of [privacyText, termsText]) for (const question of openQuestions(text(BRAND))) assert.match(question, /\?/, question);
  });

  test("the privacy text's periods are the sweep's, and its names the brand's", () => {
    const line = (start: string) => {
      const items = privacyText(BRAND).sections.find((s) => s.id === 'how-long')!.blocks.flatMap((b) => (typeof b === 'object' && 'list' in b ? b.list : []));
      return items.find((item) => item.startsWith(start)) ?? '';
    };
    assert.ok(line('Closed enquiries').includes(CLOSED_INQUIRY_RETENTION));
    assert.ok(line('Enquiries marked as spam').includes(SPAM_INQUIRY_RETENTION));
    assert.ok(line('Booking requests that were').includes(ENDED_BOOKING_RETENTION));
    const open = line('Enquiries still open');
    assert.ok(open.includes(`deleted ${OPEN_RETENTION} after their last change, or ${OPEN_RETENTION} after the travel dates if those are later`), open);
    const renamed = JSON.stringify([privacyText, termsText].map((t) => t({ name: 'Lagoon Trips', legalName: 'Lagoon Trips Ltd' })));
    assert.ok(renamed.includes('Lagoon Trips Ltd') && !renamed.includes(BRAND.name));
  });
});

describe('the legal pages', { skip: built ? false : 'no build; run `npm run build` first' }, () => {
  const site = { url: SITE, indexable: true };
  const production: Record<'unfinished' | 'finished' | 'half', RunningApp> = {} as never;
  let review: RunningApp;

  before(async () => {
    migrateTestDatabase();
    await assertConnectedToTestDatabase();
    await resetContent();
    const unfinished: LegalText = (brand) => {
      const doc = answered(privacyText)(brand);
      return { ...doc, sections: [...doc.sections, { id: 'q', heading: 'Q', blocks: [{ confirm: 'What is still open?' }] }] };
    };
    const app = (legal: ReturnType<typeof legalSite>) => listen(createApp({ media: null, bookings: false, site, canonicalOrigin: null, legal }));
    production.unfinished = await app(legalSite({ text: { privacy: unfinished, terms: unfinished }, showDrafts: false }));
    production.finished = await app(legalSite({ text: { privacy: answered(privacyText), terms: answered(termsText) }, showDrafts: false }));
    production.half = await app(legalSite({ text: { privacy: answered(privacyText), terms: unfinished }, showDrafts: false }));
    review = await app(legalSite({ text: { privacy: unfinished, terms: unfinished }, showDrafts: true }));
  }, HOOK_TIMEOUT);

  after(async () => {
    await Promise.all([...Object.values(production), review].map((a) => a?.close()));
    await pool.end();
  }, HOOK_TIMEOUT);

  const get = (app: RunningApp, path: string) => fetch(app.baseUrl + path, { redirect: 'manual' });
  const features = async (app: RunningApp) => ((await (await get(app, '/api/content')).json()) as SiteContentPayload).features.legal;
  const listed = async (app: RunningApp, path: string) => (await (await get(app, '/sitemap.xml')).text()).includes(`<loc>${SITE}${path}</loc>`);

  test('production, unfinished: no page, no text, no footer link, not in the sitemap or llms.txt', async () => {
    const app = production.unfinished;
    for (const page of PAGES) {
      const res = await get(app, `/${page}`);
      assert.equal(res.status, 404, page);
      assert.ok(!(await res.text()).includes('CLIENT TO CONFIRM'));
      const api = await get(app, `/api/legal/${page}`);
      assert.equal(api.status, 404);
      assert.deepEqual(Object.keys(await api.json()), ['error']);
      assert.equal(await listed(app, `/${page}`), false);
      assert.ok(!(await (await get(app, '/llms.txt')).text()).includes(`${SITE}/${page}`));
    }
    assert.deepEqual(await features(app), { privacy: false, terms: false });
  });

  test('production, finished: a page with its title, description and breadcrumbs, linked and listed', async () => {
    const app = production.finished;
    for (const page of PAGES) {
      const res = await get(app, `/${page}`);
      assert.equal(res.status, 200, page);
      assert.equal(res.headers.get('x-robots-tag'), null);
      const html = await res.text();
      const name = page === 'privacy' ? 'Privacy Policy' : 'Terms of Service';
      assert.ok(html.includes(`<title>${name} | ${BRAND.name}</title>`));
      assert.ok(html.includes(`<link rel="canonical" href="${SITE}/${page}"`));
      assert.match(html, /BreadcrumbList/);
      assert.doesNotMatch(html, /noindex/);
      const description = /<meta name="description" content="([^"]*)"/.exec(html)?.[1] ?? '';
      assert.ok(description.length >= 120 && description.length <= 160, `${description.length} characters`);
      const text = await (await get(app, `/api/legal/${page}`)).json();
      assert.equal(text.draft, false);
      assert.ok((await (await get(app, '/sitemap.xml')).text()).includes(`<url><loc>${SITE}/${page}</loc><lastmod>2027-01-15</lastmod></url>`), "the text's own date");
      assert.ok((await (await get(app, '/llms.txt')).text()).includes(`${SITE}/${page}`));
    }
    assert.deepEqual(await features(app), { privacy: true, terms: true });
  });

  test('each page on its own: privacy can go live while the terms wait', async () => {
    assert.deepEqual(await features(production.half), { privacy: true, terms: false });
    assert.equal((await get(production.half, '/privacy')).status, 200);
    assert.equal((await get(production.half, '/terms')).status, 404);
  });

  test('outside production, a draft is readable but noindex, and neither linked nor listed', async () => {
    for (const page of PAGES) {
      const res = await get(review, `/${page}`);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('x-robots-tag'), 'noindex');
      assert.equal((await (await get(review, `/api/legal/${page}`)).json()).draft, true);
      assert.equal(await listed(review, `/${page}`), false);
    }
    assert.deepEqual(await features(review), { privacy: false, terms: false });
    for (const path of ['/api/legal/other', '/api/legal/constructor']) assert.equal((await get(review, path)).status, 404);
  });

  test('the built client holds none of the text, finished or not', () => {
    const marks = [privacyText, termsText].map((text) => text(BRAND).sections[1].heading);
    for (const file of readdirSync(join(ROOT, 'dist', 'assets')).filter((f) => f.endsWith('.js'))) {
      const js = readFileSync(join(ROOT, 'dist', 'assets', file), 'utf8');
      for (const mark of [...marks, ...openQuestions(privacyText(BRAND)), ...openQuestions(termsText(BRAND))]) assert.ok(!js.includes(mark), `${file}: ${mark}`);
    }
  });
});
