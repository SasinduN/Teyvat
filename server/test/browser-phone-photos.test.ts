// Must be first: points the server at the test database, or refuses to run.
import './test-db';

/**
 * What a phone downloads, in Chrome: photos uploaded through Admin → Media itself, then shown as
 * the home slides, a destination and a tour. At 390 px and a pixel ratio of 3 every one is a phone
 * file of 200 kB at most, the first and the later slides alike, and each is fetched once. A desktop
 * still gets the photo itself. The bucket is `https://r2.test`, answered from memory.
 *
 * Needs `npm run build` and Chrome; skipped otherwise.
 */
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { after, before, describe, test } from 'node:test';

import sharp from 'sharp';

import { PHONE_BYTES } from '../../shared/phone-photos';
import { createApp } from '../src/app';
import { pool } from '../src/db';
import { memoryStore } from '../src/media/store';
import { findChrome, launchChrome, type Chrome, type Page } from './chrome';
import { assertConnectedToTestDatabase, createUser, listen, migrateTestDatabase, PASSWORD, resetAuthTables, resetContent, type RunningApp } from './helpers';
import { HOOK_TIMEOUT } from './timeouts';

const executable = findChrome();
const built = existsSync(join(resolve(import.meta.dirname, '..', '..'), 'dist', 'index.html'));
const skip = !executable ? 'no Chrome found; set CHROME_PATH to run these' : !built ? 'no build; run `npm run build` first' : false;
const BASE = 'https://r2.test';

describe('photos on a phone, in Chrome', { skip, timeout: 4 * 60_000 }, () => {
  let app: RunningApp;
  let chrome: Chrome;
  let page: Page;
  let folder: string;
  const store = memoryStore();
  let requested: string[] = [];
  let missing = '';
  /** The uploads' URLs, in the order they went up. */
  let photos: string[] = [];

  before(async () => {
    migrateTestDatabase();
    await assertConnectedToTestDatabase();
    await resetContent();
    await resetAuthTables();
    await createUser();
    await pool.query('truncate public.media, public.media_phone_files');
    app = await listen(createApp({ media: { store, publicBaseUrl: BASE }, bookings: false }));
    folder = mkdtempSync(join(tmpdir(), 'phone-photos-'));
    // Detailed, as a real photo is: well over 200 kB at 2000 px.
    for (const [i, background] of ['#4a7a5a', '#5a6a8a', '#8a6a4a'].entries()) {
      writeFileSync(join(folder, `${i}.jpg`), await sharp({ create: { width: 2400, height: 1600, channels: 3, background, noise: { type: 'gaussian', mean: 110 + i * 20, sigma: 40 } } }).blur(1.6).jpeg({ quality: 90 }).toBuffer());
    }
    chrome = await launchChrome(executable!);
    page = await chrome.newPage();
    for (const domain of ['Page', 'Network', 'DOM']) await page.send(`${domain}.enable`);
    await page.send('Network.setCacheDisabled', { cacheDisabled: true });
    await page.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `window.__cls = 0; new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.sources.some((s) => s.node && s.node.nodeName !== 'BODY')) window.__cls += e.value; }).observe({ type: 'layout-shift', buffered: true });`
    });
    await page.send('Fetch.enable', { patterns: [{ urlPattern: `${BASE}/*` }, { urlPattern: 'https://images.unsplash.com/*' }] });
    page.on('Fetch.requestPaused', (event) => {
      const { requestId, request } = event as { requestId: string; request: { url: string } };
      const ours = request.url.startsWith(`${BASE}/`);
      const key = request.url.slice(BASE.length + 1);
      if (ours) requested.push(key);
      const object = ours && key !== missing ? store.objects.get(key) : undefined;
      void page.send('Fetch.fulfillRequest', object
        ? { requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: object.contentType }], body: Buffer.from(object.bytes).toString('base64') }
        : { requestId, responseCode: 404 }).catch(() => undefined);
    });
  }, HOOK_TIMEOUT);

  after(async () => {
    if (folder) rmSync(folder, { recursive: true, force: true });
    await chrome?.close();
    await app?.close();
    await resetContent().catch(() => undefined);
    await pool.query('truncate public.media, public.media_phone_files').catch(() => undefined);
    await pool.end();
  }, HOOK_TIMEOUT);

  async function until(expression: string, what: string, ms = 20_000): Promise<void> {
    const end = Date.now() + ms;
    while (!(await page.evaluate<boolean>(`(() => { try { return Boolean(${expression}); } catch { return false; } })()`).catch(() => false))) {
      if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
      await sleep(50);
    }
  }
  async function visit(path: string, width: number, dpr: number): Promise<void> {
    await page.send('Emulation.setDeviceMetricsOverride', { width, height: width < 700 ? 844 : 900, deviceScaleFactor: dpr, mobile: width < 700 });
    await page.send('Page.navigate', { url: 'about:blank' });
    await until(`location.href === 'about:blank'`, 'a blank page');
    requested = [];
    await page.send('Page.navigate', { url: app.baseUrl + path });
    await until(`document.querySelector('main h1') && document.querySelector('footer')`, path);
  }
  const loaded = (selector: string) => until(`(() => { const i = document.querySelector(${JSON.stringify(selector)}); return i.complete && i.naturalWidth > 0; })()`, selector);
  const current = (selector: string) => page.evaluate<string>(`document.querySelector(${JSON.stringify(selector)}).currentSrc`);
  const bytesOf = (key: string) => store.objects.get(key)!.bytes.length;
  function allSmall(what: string): void {
    assert.ok(requested.length > 0, what);
    for (const key of requested) {
      assert.match(key, /^phone\//, `${what}: ${key}, ${bytesOf(key)} bytes`);
      assert.ok(bytesOf(key) <= PHONE_BYTES, `${what}: ${key} is ${bytesOf(key)} bytes`);
    }
    assert.equal(new Set(requested).size, requested.length, `${what}: each once: ${requested.join(', ')}`);
  }

  test('an upload in Admin → Media makes its phone files, all within the budget', async () => {
    await visit('/', 1280, 1);
    await page.evaluate(`fetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'admin@example.test', password: ${JSON.stringify(PASSWORD)} }) }).then((r) => r.status)`);
    await page.send('Page.navigate', { url: `${app.baseUrl}/admin/media` });
    await until(`document.querySelector('input[type=file]')`, 'the library');
    const { root } = (await page.send('DOM.getDocument')) as { root: { nodeId: number } };
    const { nodeId } = (await page.send('DOM.querySelector', { nodeId: root.nodeId, selector: 'input[type=file]' })) as { nodeId: number };
    await page.send('DOM.setFileInputFiles', { nodeId, files: [0, 1, 2].map((i) => join(folder, `${i}.jpg`)) });
    await until(`document.body.textContent.includes('3 images uploaded')`, 'the uploads', 60_000);

    const { rows } = await pool.query<{ url: string; bytes: number; widths: number[]; most: number }>(
      `select m.url, m.bytes, array_agg(p.width order by p.width) as widths, max(p.bytes) as most
         from public.media m join public.media_phone_files p on p.media_id = m.id group by m.id order by m.created_at`
    );
    assert.equal(rows.length, 3);
    for (const row of rows) {
      assert.ok(row.bytes > PHONE_BYTES, `precondition: the photo itself is ${row.bytes} bytes`);
      assert.ok(row.most <= PHONE_BYTES, JSON.stringify(row));
      assert.deepEqual(row.widths.slice(0, 2), [480, 800]);
    }
    photos = rows.map((r) => r.url);
    const { rows: slides } = await pool.query<{ id: string }>('select id from public.hero_slides where published order by sort_order, id');
    for (const [i, { id }] of slides.entries()) await pool.query('update public.hero_slides set image = $1 where id = $2', [photos[i % 3], id]);
    await pool.query('delete from public.hero_slides where id = any($1)', [slides.slice(3).map((s) => s.id)]);
    await pool.query('update public.tours set image = $1', [photos[1]]);
    await pool.query('update public.destinations set image = $1', [photos[2]]);
  });

  test('home at 390 px, pixel ratio 3: the first slide and the later ones are phone files, each fetched once', async () => {
    await visit('/', 390, 3);
    await loaded('.te-hero-slide[data-active=true] img');
    assert.match(await current('.te-hero-slide[data-active=true] img'), /\/phone\//);
    for (const n of [1, 2]) {
      await page.evaluate(`(document.querySelector('[aria-label="Next featured destination"]').click(), true)`);
      await until(`document.querySelectorAll('.te-hero-slide')[${n}].dataset.active === 'true'`, `slide ${n + 1}`);
      assert.match(await current('.te-hero-slide[data-active=true] img'), /\/phone\//, `slide ${n + 1}`);
    }
    allSmall('home');
    const box = await page.evaluate<number[]>(`(() => { const i = document.querySelector('.te-hero-slide[data-active=true] img').getBoundingClientRect(); const s = document.querySelector('.te-hero-slide[data-active=true]').getBoundingClientRect(); return [i.width - s.width, i.height - s.height].map(Math.round); })()`);
    assert.deepEqual(box, [0, 0], 'the photo still fills its slide');
    assert.ok((await page.evaluate<number>('window.__cls')) < 0.01);
  });

  for (const width of [375, 390, 412]) {
    for (const dpr of [2, 3]) {
      test(`home at ${width} px, pixel ratio ${dpr}: the preload, the server's photo and React's are one file, fetched once`, async () => {
        await visit('/', width, dpr);
        await loaded('.te-hero-slide[data-active=true] img');
        await sleep(300);
        const { preload, source } = await page.evaluate<Record<'preload' | 'source', (string | null)[]>>(`(() => {
          const link = [...document.head.querySelectorAll('link[rel=preload][as=image]')].filter((l) => !l.media || matchMedia(l.media).matches);
          const source = document.querySelector('.te-hero-slide[data-active=true] source');
          return { preload: link.length === 1 ? [link[0].media, link[0].imageSrcset, link[0].imageSizes] : [String(link.length)], source: [source.media, source.srcset, source.sizes] };
        })()`);
        assert.deepEqual(preload, source, 'the preload offers what the <picture> offers');
        const shown = await current('.te-hero-slide[data-active=true] img');
        // The first slide's photo in any size; the sections below have photos of their own.
        const { rows } = await pool.query<{ url: string }>('select p.url from public.media_phone_files p join public.media m on m.id = p.media_id where m.url = $1', [photos[0]]);
        const files = [photos[0], ...rows.map((row) => row.url)].map((url) => url.slice(BASE.length + 1));
        assert.ok(files.length > 3, 'precondition: its phone files');
        assert.deepEqual(requested.filter((key) => files.includes(key)), [shown.slice(BASE.length + 1)], 'one request: the file on screen');
        assert.match(shown, /\/phone\//);
        assert.ok(await page.evaluate<boolean>(`document.querySelector('#root').hasAttribute('data-ssr')`), 'server-rendered');
      });
    }
  }

  for (const [path, selector] of [['/tours/island-in-7-days', '.te-page-hero img'], ['/destinations/galle', '.te-page-hero img'], ['/tours', '.te-page-hero img']] as const) {
    test(`${path} at 390 px, pixel ratio 3: phone files only`, async () => {
      await visit(path, 390, 3);
      await loaded(selector);
      await page.evaluate(`(async () => { document.documentElement.style.scrollBehavior = 'auto'; for (let y = 0; y < document.body.scrollHeight; y += 500) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 40)); } return true; })()`);
      await sleep(300);
      // A photo used in the header and on a card has two srcset picks at most; none is the full file.
      requested = [...new Set(requested)];
      allSmall(path);
    });
  }

  test('a desktop still gets the photo itself, once', async () => {
    await visit('/', 1280, 1);
    await loaded('.te-hero-slide[data-active=true] img');
    assert.equal(await current('.te-hero-slide[data-active=true] img'), photos[0]);
    assert.deepEqual(requested.filter((k) => k.startsWith('phone/')), []);
    assert.equal(requested.filter((k) => photos[0].endsWith(k)).length, 1);
  });

  test("a phone file R2 can't serve: the photo itself instead", async () => {
    await visit('/', 390, 3);
    await loaded('.te-hero-slide[data-active=true] img');
    missing = (await current('.te-hero-slide[data-active=true] img')).slice(BASE.length + 1);
    try {
      await visit('/', 390, 3);
      await until(`document.querySelector('.te-hero-slide[data-active=true] img').currentSrc === ${JSON.stringify(photos[0])}`, 'the photo itself');
      await loaded('.te-hero-slide[data-active=true] img');
    } finally {
      missing = '';
    }
  });
});
