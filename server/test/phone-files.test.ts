// Must be first: points the server at the test database, or refuses to run.
import './test-db';

/**
 * Phone files on the server: the rule (`shared/phone-photos.ts`), storing and deleting them,
 * `/api/content` and the home preload, and `images:phone-files`' work with real encoding. In the
 * browser: `browser-phone-photos.test`.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { after, before, beforeEach, describe, test } from 'node:test';

import sharp from 'sharp';

import type { MediaItem, SiteContentPayload } from '../../shared/api';
import { makePhoneFiles, PHONE_BYTES } from '../../shared/phone-photos';
import { createApp } from '../src/app';
import { pool } from '../src/db';
import { addPhoneFiles, photosWithoutPhoneFiles, type PhotoEncoder } from '../src/media/phone-files';
import { runRebase, urlsUnder } from '../src/media/maintenance';
import { memoryStore } from '../src/media/store';
import {
  assertConnectedToTestDatabase, createUser, listen, login, migrateTestDatabase, PASSWORD,
  resetAuthTables, resetContent, seedPhotoSet, sessionTokenFrom, withSession, type RunningApp
} from './helpers';
import { HOOK_TIMEOUT } from './timeouts';

const BASE = 'https://r2.test';

describe('which phone files a photo gets', () => {
  /** A photo whose file weighs `perPixel` bytes a pixel at quality 100. */
  const make = async (sourceWidth: number, perPixel: number) => {
    const files = await makePhoneFiles(
      sourceWidth,
      async (width, quality) => ({ quality, bytes: Math.round(width * width * 0.66 * perPixel * (quality / 100)) }),
      (f) => f.bytes
    );
    return files.map((f) => ({ width: f.width, ...f.file }));
  };

  test('most photos: 1200 px, then 800 and 480, at the best quality that fits', async () => {
    const files = await make(2000, 0.2);
    assert.deepEqual(files.map((f) => f.width), [1200, 800, 480], 'widest first');
    assert.deepEqual(files.map((f) => f.quality), [80, 80, 80]);
  });

  test('a very detailed photo: narrower rather than damaged, and still in the budget', async () => {
    const detailed = await make(2000, 0.6);
    assert.equal(detailed[0].width, 960);
    assert.ok(detailed[0].quality >= 50);
    const extreme = await make(2000, 0.9);
    assert.deepEqual(extreme.map((f) => f.width), [800, 480], '800 px is the widest it can have');
    for (const f of [...detailed, ...extreme]) assert.ok(f.bytes <= PHONE_BYTES, JSON.stringify(f));
  });

  test('never wider than the photo, and always at least one', async () => {
    assert.deepEqual((await make(1000, 0.2)).map((f) => f.width), [1000, 800, 480]);
    assert.deepEqual((await make(800, 0.2)).map((f) => f.width), [800, 480]);
    assert.deepEqual((await make(300, 0.2)).map((f) => f.width), [300]);
    assert.deepEqual((await make(300, 9)).map((f) => f.width), [300]);
  });
});

/** A photo with real detail: noise, softened a little. */
const photo = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: '#4a7a5a', noise: { type: 'gaussian', mean: 128, sigma: 60 } } }).blur(1.2).jpeg({ quality: 92 }).toBuffer();

const encoder: PhotoEncoder = async (bytes) => ({
  width: (await sharp(bytes).metadata()).width,
  encode: (width, quality) => sharp(bytes).resize({ width }).webp({ quality, effort: 0 }).toBuffer()
});

describe('phone files on the running site', () => {
  let app: RunningApp;
  let token: string;
  let big: Buffer;
  let small: Buffer;
  const store = memoryStore();
  const media = { store, publicBaseUrl: BASE };

  before(async () => {
    migrateTestDatabase();
    await assertConnectedToTestDatabase();
    await resetAuthTables();
    await createUser();
    app = await listen(createApp({ media }));
    token = sessionTokenFrom(await login(app, 'admin@example.test', PASSWORD))!;
    big = await photo(1600, 1067);
    small = await sharp(big).resize({ width: 480 }).webp({ quality: 60 }).toBuffer();
  }, HOOK_TIMEOUT);

  beforeEach(async () => {
    await resetContent();
    await pool.query('truncate public.media, public.media_phone_files');
    store.objects.clear();
    store.failures.put = false;
  }, HOOK_TIMEOUT);

  after(async () => {
    await pool.query('truncate public.media, public.media_phone_files').catch(() => undefined);
    await app?.close();
    await pool.end();
  }, HOOK_TIMEOUT);

  const send = (path: string, bytes: Uint8Array | string, options: { session?: boolean; origin?: string } = {}) =>
    fetch(`${app.baseUrl}/api/admin/media${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream', Origin: options.origin ?? app.baseUrl, ...(options.session === false ? {} : withSession(token)) },
      body: bytes as Uint8Array<ArrayBuffer>
    });
  const uploaded = async (bytes: Uint8Array = big) => (await (await send('?folder=hero', bytes)).json()) as MediaItem;
  const content = async () => (await (await fetch(`${app.baseUrl}/api/content`)).json()) as SiteContentPayload;
  const count = async () => (await pool.query<{ n: number }>('select count(*)::int as n from public.media_phone_files')).rows[0].n;

  test('storing one: staff only, a real WebP or JPEG, a sane width, never replaced', async () => {
    const item = await uploaded();
    const path = `/${item.id}/phone-files?width=480`;
    assert.equal((await send(path, small, { session: false })).status, 401);
    assert.equal((await send(path, small, { origin: 'https://evil.example' })).status, 403);
    for (const width of ['', '0', '-1', '1201', '4.5', '480;drop']) assert.equal((await send(`/${item.id}/phone-files?width=${encodeURIComponent(width)}`, small)).status, 400, width);
    assert.equal((await send(path, '<svg/>')).status, 415);
    assert.equal((await send(path, await sharp(small).png().toBuffer())).status, 415);
    assert.equal((await send(path, Buffer.alloc(1024 * 1024 + 1))).status, 413);
    assert.equal((await send('/not-an-id/phone-files?width=480', small)).status, 404);
    assert.equal(await count(), 0);
    assert.equal(store.objects.size, 1, 'only the photo');

    assert.equal((await send(path, small)).status, 204);
    const before = [...store.objects.keys()];
    assert.equal((await send(path, small)).status, 409);
    assert.deepEqual([...store.objects.keys()], before, 'the second copy was taken back out, the first stays');

    store.failures.put = true;
    assert.equal((await send(`/${item.id}/phone-files?width=800`, small)).status, 502);
    assert.equal(await count(), 1);
  });

  test('the site is told of them only for photos it shows; the library lists the photo once; deleting takes them along', async () => {
    const shown = await uploaded();
    const unused = await uploaded();
    for (const item of [shown, unused]) for (const width of [800, 480]) assert.equal((await send(`/${item.id}/phone-files?width=${width}`, small)).status, 204);
    const slide = (await content()).heroSlides[0].id;
    await pool.query('update public.hero_slides set image = $1 where id = $2', [shown.url, slide]);

    const payload = await content();
    assert.deepEqual(Object.keys(payload.phoneSrcSets), [shown.url]);
    assert.match(payload.phoneSrcSets[shown.url], /^https:\/\/r2\.test\/phone\/\S+\.webp 480w, https:\/\/r2\.test\/phone\/\S+\.webp 800w$/);

    // The home page's head: one preload each side of 768 px, so the photo is fetched once.
    const preloads = ((await (await fetch(app.baseUrl)).text()).match(/<link rel="preload" as="image"[^>]*>/g) ?? []);
    assert.equal(preloads.length, 2, preloads.join('\n'));
    assert.match(preloads[0], /media="\(max-width: 767px\)" imagesrcset="https:\/\/r2\.test\/phone\/[^"]* 800w" imagesizes="100vw"/);
    assert.ok(preloads[1].includes(`href="${shown.url}" media="(min-width: 768px)"`), preloads[1]);

    const library = (await (await fetch(`${app.baseUrl}/api/admin/media`, { headers: withSession(token) })).json()) as { items: MediaItem[] };
    assert.equal(library.items.length, 2);
    const gone = await fetch(`${app.baseUrl}/api/admin/media/${unused.id}`, { method: 'DELETE', headers: { Origin: app.baseUrl, ...withSession(token) } });
    assert.equal(gone.status, 204);
    assert.equal(await count(), 2);
    assert.equal(store.objects.size, 3, 'the other photo and its two');
  });

  test('images:phone-files: every photo without them, only adding, and a second run has nothing to do', async () => {
    const upload = await uploaded();
    const done = await uploaded();
    assert.equal((await send(`/${done.id}/phone-files?width=480`, small)).status, 204);
    const set = await seedPhotoSet('ella', BASE, [480, 768, 1280, 1920]);
    const upscaled = await seedPhotoSet('jaffna', BASE, [480, 768, 1280, 1920]);
    const missing = await pool.query(`insert into public.media (key, url, content_type, bytes) values ('hero/1-aa.webp', $1, 'image/webp', 1) returning url`, [`${BASE}/hero/1-aa.webp`]);
    const at = (files: typeof set, width: number) => files.find((f) => f.width === width)!.url;

    const todo = await photosWithoutPhoneFiles(pool);
    assert.deepEqual(todo.map((p) => p.url).sort(), [upload.url, at(set, 1280), at(upscaled, 1280), missing.rows[0].url].sort(), 'a set once');
    assert.equal(todo.find((p) => p.url === at(set, 1280))!.source, at(set, 1920), 'from its best file');
    assert.equal(todo.find((p) => p.url === at(upscaled, 1280))!.source, at(upscaled, 1280), 'but not an upscaled one');

    const download = async (url: string) => (url === missing.rows[0].url ? { reason: 'HTTP 404' } : { bytes: big });
    const before = new Map([...store.objects].map(([key, o]) => [key, o.bytes]));
    const rows = await pool.query('select * from public.media order by key');

    const dry = await addPhoneFiles(pool, null, download, encoder, { dryRun: true });
    assert.equal(dry.length, 4);
    assert.equal(await count(), 1, 'a dry run stores nothing');
    assert.equal(store.objects.size, before.size);

    const other = { store, publicBaseUrl: 'https://other.test' };
    await assert.rejects(addPhoneFiles(pool, other, download, encoder, { dryRun: false }), /not in this bucket/, "another bucket's variables");
    const warned: string[] = [];
    await addPhoneFiles(pool, other, download, encoder, { dryRun: true, log: (line) => warned.push(line) });
    assert.match(warned[0], /^WARNING: 4 of 4 .* will refuse/);
    assert.equal(await count(), 1);
    assert.equal(store.objects.size, before.size);

    const outcomes = await addPhoneFiles(pool, media, download, encoder, { dryRun: false });
    assert.deepEqual(outcomes.filter((o) => o.status === 'failed'), [{ url: missing.rows[0].url, status: 'failed', reason: 'HTTP 404' }]);
    for (const o of outcomes) {
      if (o.status !== 'made') continue;
      assert.ok(o.files[0].width >= 800 && o.files.at(-1)!.width === 480, JSON.stringify(o));
      for (const f of o.files) assert.ok(f.bytes <= PHONE_BYTES, JSON.stringify(o));
    }
    for (const [key, bytes] of before) assert.equal(store.objects.get(key)?.bytes, bytes, `${key} untouched`);
    assert.deepEqual((await pool.query('select * from public.media order by key')).rows, rows.rows);

    assert.deepEqual((await photosWithoutPhoneFiles(pool)).map((p) => p.url), [missing.rows[0].url], 'only the failed one is left');
  });

  test('media:rebase moves them and checks their files; the migration can run twice', async () => {
    const item = await uploaded();
    await send(`/${item.id}/phone-files?width=480`, small);
    assert.ok((await urlsUnder(pool, BASE)).some((u) => u.includes('/phone/')));
    const client = await pool.connect();
    try {
      const result = await runRebase(client, BASE, 'https://new.test', { dryRun: false });
      assert.equal(result.phoneFiles, 1);
      assert.deepEqual(result.leftover, {});
    } finally {
      client.release();
    }
    await pool.query(readFileSync(resolve(import.meta.dirname, '../../db/migrations/0036_media_phone_files.sql'), 'utf8'));
    assert.equal(await count(), 1);
  });
});
