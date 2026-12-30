// Must be first: points the server at the test database, or refuses to run.
import './test-db';

/**
 * The legal pages in Chrome: a draft with its notice and questions outside production; in
 * production the 404 page and no footer link while unfinished, then the text, the footer's links
 * and the newsletter line once finished. A link filled in under Admin → Settings wins.
 * Needs `npm run build` and Chrome; skipped otherwise.
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { after, before, describe, test } from 'node:test';

import { privacyText } from '../../shared/legal/privacy';
import type { LegalText } from '../../shared/legal/document';
import { createApp } from '../src/app';
import { pool } from '../src/db';
import { legalSite } from '../src/legal';
import { findChrome, launchChrome, type Chrome, type Page } from './chrome';
import { assertConnectedToTestDatabase, listen, migrateTestDatabase, resetContent, type RunningApp } from './helpers';
import { HOOK_TIMEOUT } from './timeouts';

const executable = findChrome();
const built = existsSync(join(resolve(import.meta.dirname, '..', '..'), 'dist', 'index.html'));
const skip = !executable ? 'no Chrome found; set CHROME_PATH to run these' : !built ? 'no build; run `npm run build` first' : false;

const finished: LegalText = (brand) => {
  const doc = privacyText(brand);
  return { ...doc, sections: doc.sections.map((s) => ({ ...s, blocks: s.blocks.filter((b) => !(typeof b === 'object' && 'confirm' in b)) })) };
};
const unfinished: LegalText = (brand) => {
  const doc = finished(brand);
  return { ...doc, sections: [...doc.sections, { id: 'open', heading: 'Open', blocks: [{ confirm: 'What is still open?' }] }] };
};

describe('the legal pages, in Chrome', { skip, timeout: 3 * 60_000 }, () => {
  let chrome: Chrome;
  let review: RunningApp;
  let hidden: RunningApp;
  let live: RunningApp;

  before(async () => {
    migrateTestDatabase();
    await assertConnectedToTestDatabase();
    await resetContent();
    const app = (text: LegalText, showDrafts: boolean) => listen(createApp({ media: null, bookings: false, legal: legalSite({ text: { privacy: text, terms: text }, showDrafts }) }));
    [review, hidden, live] = [await app(unfinished, true), await app(unfinished, false), await app(finished, false)];
    chrome = await launchChrome(executable!);
  }, HOOK_TIMEOUT);

  after(async () => {
    await chrome?.close();
    await Promise.all([review, hidden, live].map((a) => a?.close()));
    await pool.end();
  }, HOOK_TIMEOUT);

  async function open(app: RunningApp, path: string, ready: string, width = 1280): Promise<Page> {
    const page = await chrome.newPage();
    await page.send('Page.enable');
    await page.send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 700 });
    await page.send('Page.navigate', { url: app.baseUrl + path });
    const until = Date.now() + 15_000;
    while (!(await page.evaluate<boolean>(`Boolean(document.querySelector('footer') && (${ready}))`).catch(() => false))) {
      if (Date.now() > until) throw new Error(`timed out waiting for ${path}`);
      await sleep(50);
    }
    return page;
  }
  const close = (page: Page) => page.send('Page.close').catch(() => undefined);
  const footer = (page: Page) =>
    page.evaluate<Record<string, string>>(`Object.fromEntries([...document.querySelectorAll('footer a')].map((a) => [a.textContent.trim(), a.getAttribute('href')]))`);

  test('a draft: the notice, the text and each question, with one h1 and no sideways scroll', async () => {
    for (const [path, width] of [['/privacy', 1280], ['/terms', 375]] as const) {
      const page = await open(review, path, `document.querySelector('[data-legal-draft]')`, width);
      try {
        assert.equal(await page.evaluate<number>(`document.querySelectorAll('h1').length`), 1);
        assert.equal(await page.evaluate<number>(`document.querySelectorAll('[data-legal-confirm]').length`), 1);
        assert.equal(await page.evaluate<boolean>('document.documentElement.scrollWidth <= document.documentElement.clientWidth'), true, 'no sideways scroll');
        assert.equal((await footer(page))['Privacy Policy'], undefined, 'a draft is not linked');
      } finally {
        await close(page);
      }
    }
  });

  test('production, unfinished: the 404 page, and nothing in the footer', async () => {
    const page = await open(hidden, '/privacy', `document.querySelector('[data-not-found]')`);
    try {
      const links = await footer(page);
      assert.equal(links['Privacy Policy'], undefined);
      assert.equal(links['Terms of Service'], undefined);
    } finally {
      await close(page);
    }
  });

  test("production, finished: the text without a notice, linked from the footer and the newsletter's line; a filled setting wins", async () => {
    let page = await open(live, '/privacy', `document.querySelectorAll('[data-legal="privacy"] h2').length > 5`);
    try {
      assert.equal(await page.evaluate<boolean>(`Boolean(document.querySelector('[data-legal-draft], [data-legal-confirm]'))`), false);
      const links = await footer(page);
      assert.equal(links['Privacy Policy'], '/privacy');
      assert.equal(links['Terms of Service'], '/terms');
      assert.match(await page.evaluate<string>(`document.querySelector('[data-newsletter-consent]').textContent.replace(/\\s+/g, ' ').trim()`), /See our Privacy Policy\.$/);
    } finally {
      await close(page);
    }
    await pool.query(`update public.site_settings set privacy_url = 'https://serendib.travel/privacy' where id`);
    page = await open(live, '/about', `document.querySelector('main h1')`);
    try {
      const links = await footer(page);
      assert.equal(links['Privacy Policy'], 'https://serendib.travel/privacy');
      assert.equal(links['Terms of Service'], '/terms');
    } finally {
      await close(page);
      await pool.query('update public.site_settings set privacy_url = null where id');
    }
  });
});
