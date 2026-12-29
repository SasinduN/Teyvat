// Must be first: points the server at the test database, or refuses to run.
import './test-db';

/**
 * Ad measurement, on the server: when the Meta Pixel is on (`META_PIXEL_ID`, and a published
 * privacy policy in production), the CSP in both states, and the campaign labels saved with an
 * enquiry or a tour booking request. In the browser: `browser-ads.test`.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { after, before, beforeEach, describe, mock, test } from 'node:test';

import { adsAllowedOn } from '../../shared/ad-tracking';
import { blankLocation } from '../../shared/booking';
import { campaignLabel, cleanCampaign, cleanCampaignValue } from '../../shared/campaign';
import type { InquiryRow } from '../../shared/database.types';
import type { LegalText } from '../../shared/legal/document';
import { createApp } from '../src/app';
import { pool } from '../src/db';
import { readMetaPixelId } from '../src/env';
import { inquiriesCsv } from '../src/inquiries/csv';
import { legalSite } from '../src/legal';
import {
  assertConnectedToTestDatabase, browserHeaders, createUser, listen, login, migrateTestDatabase, PASSWORD,
  resetAuthTables, resetContent, sessionTokenFrom, withSession, type RunningApp
} from './helpers';
import { HOOK_TIMEOUT } from './timeouts';

const PIXEL = '1234567890123456';
const finished: LegalText = () => ({ updated: '2027-01-01', intro: 'x', sections: [{ id: 'a', heading: 'A', blocks: ['Text.'] }] });
const unfinished: LegalText = () => ({ updated: '2027-01-01', intro: 'x', sections: [{ id: 'a', heading: 'A', blocks: [{ confirm: 'What?' }] }] });

function warnings<T>(run: () => T): { result: T; lines: string[] } {
  const lines: string[] = [];
  const warn = mock.method(console, 'warn', (line: string) => void lines.push(line));
  try {
    return { result: run(), lines };
  } finally {
    warn.mock.restore();
  }
}

describe('META_PIXEL_ID', () => {
  test('digits only; unset is quiet, and anything else warns without repeating it', () => {
    assert.deepEqual(warnings(() => readMetaPixelId({})), { result: null, lines: [] });
    assert.deepEqual(warnings(() => readMetaPixelId({ META_PIXEL_ID: '  ' })), { result: null, lines: [] });
    assert.deepEqual(warnings(() => readMetaPixelId({ META_PIXEL_ID: ` ${PIXEL} ` })), { result: PIXEL, lines: [] });
    for (const bad of ['abc', '12345', '1'.repeat(21), "123456');alert(1", '123 456 789']) {
      const { result, lines } = warnings(() => readMetaPixelId({ META_PIXEL_ID: bad }));
      assert.equal(result, null, bad);
      assert.equal(lines.length, 1);
      assert.ok(!lines[0].includes(bad), 'the value is not in the log');
    }
  });

  test('never on the admin or the unsubscribe page', () => {
    for (const path of ['/admin', '/admin/', '/Admin/inquiries', '/unsubscribe', '/unsubscribe/', '/api/content']) assert.equal(adsAllowedOn(path), false, path);
    for (const path of ['/', '/booking', '/administration', '/tours/x']) assert.equal(adsAllowedOn(path), true, path);
  });
});

describe('campaign labels as text', () => {
  test('trimmed, one line, no control or invisible characters, 100 characters, never an error', () => {
    assert.equal(cleanCampaignValue('  facebook  '), 'facebook');
    assert.equal(cleanCampaignValue('a\u0000b\r\nc\t d\u202ee\u200b'), 'a b c d e');
    assert.equal(cleanCampaignValue('x'.repeat(500)), 'x'.repeat(100));
    assert.equal(Array.from(cleanCampaignValue('😀'.repeat(200))!).length, 100, 'whole characters');
    for (const nothing of ['', '   ', '\u0000', null, undefined, 7, {}, ['a']]) assert.equal(cleanCampaignValue(nothing), null);
    assert.deepEqual(cleanCampaign('nonsense'), { utm_source: null, utm_medium: null, utm_campaign: null, utm_content: null });
    assert.equal(campaignLabel(cleanCampaign({ utm_source: 'facebook', utm_campaign: 'transfers', fbclid: 'x' })), 'Source: facebook · Campaign: transfers');
    assert.equal(campaignLabel(cleanCampaign({})), null);
  });
});

describe('the running site', () => {
  let app: RunningApp;
  let off: RunningApp;
  let token: string;
  let ips = 0;

  before(async () => {
    migrateTestDatabase();
    await assertConnectedToTestDatabase();
    await resetContent();
    await resetAuthTables();
    await createUser();
    const notifier = { newInquiry() {} };
    app = await listen(createApp({ media: null, notifier, bookings: true, metaPixelId: PIXEL }));
    off = await listen(createApp({ media: null, notifier }));
    token = sessionTokenFrom(await login(app, 'admin@example.test', PASSWORD))!;
  }, HOOK_TIMEOUT);

  beforeEach(async () => {
    await pool.query('truncate public.inquiries, public.inquiry_attempts, public.booking_notifications, public.booking_history, public.bookings, public.booking_attempts');
  }, HOOK_TIMEOUT);

  after(async () => {
    await app?.close();
    await off?.close();
    await pool.end();
  }, HOOK_TIMEOUT);

  const csp = async (target: RunningApp, path: string) => {
    const header = (await fetch(target.baseUrl + path)).headers.get('content-security-policy') ?? '';
    return Object.fromEntries(header.split('; ').map((d) => [d.split(' ')[0], d.split(' ').slice(1)]));
  };
  const pixelOf = async (target: RunningApp) => (await (await fetch(`${target.baseUrl}/api/content`)).json()).features.metaPixelId;

  test('the CSP: two Meta hosts with a pixel, nothing added on /admin or /unsubscribe, unchanged without one', async () => {
    const without = await csp(off, '/');
    assert.ok(!JSON.stringify(without).includes('facebook'));
    for (const path of ['/admin', '/admin/login', '/unsubscribe']) assert.deepEqual(await csp(app, path), without, path);

    const withPixel = await csp(app, '/');
    assert.deepEqual(withPixel['script-src'], ["'self'", 'https://connect.facebook.net']);
    assert.deepEqual(withPixel['connect-src'], ["'self'", 'https://www.facebook.com']);
    assert.deepEqual(withPixel['img-src'], [...without['img-src'], 'https://www.facebook.com']);
    for (const name of Object.keys(without)) if (!['script-src', 'connect-src', 'img-src'].includes(name)) assert.deepEqual(withPixel[name], without[name], name);
  });

  test('in production it waits for the privacy policy, and says so', async () => {
    const start = (privacy: LegalText, showDrafts: boolean) =>
      warnings(() => createApp({ media: null, metaPixelId: PIXEL, legal: legalSite({ text: { privacy }, showDrafts }) }));
    const cases: [LegalText, boolean, string | null][] = [[unfinished, false, null], [finished, false, PIXEL], [unfinished, true, PIXEL]];
    for (const [text, showDrafts, expected] of cases) {
      const { result, lines } = start(text, showDrafts);
      const running = await listen(result);
      try {
        assert.equal(await pixelOf(running), expected);
        assert.equal(JSON.stringify(await csp(running, '/')).includes('facebook'), expected !== null);
        assert.equal(lines.filter((l) => l.includes('privacy policy is not published')).length, expected ? 0 : 1);
      } finally {
        await running.close();
      }
    }
    assert.equal(await pixelOf(off), null);
  });

  const enquiry = { name: 'Nimali', email: 'n@example.test', phone: '', travelers: '2 Adults', dates: 'Next 3 Months', subject: '', message: '' };
  const send = (body: unknown) =>
    fetch(`${app.baseUrl}/api/inquiries`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: app.baseUrl, 'X-Forwarded-For': `198.19.0.${(ips += 1)}` }, body: JSON.stringify(body) });

  test('an enquiry keeps its labels: cleaned, optional, and never a reason to refuse it', async () => {
    assert.equal((await send({ ...enquiry, utm_source: ' facebook ', utm_medium: 'paid', utm_campaign: 'y'.repeat(300), utm_content: '=HYPERLINK("http://evil")', fbclid: 'secret-click-id' })).status, 201);
    assert.equal((await send(enquiry)).status, 201);
    assert.equal((await send({ ...enquiry, utm_source: { a: 1 }, utm_medium: 5, utm_campaign: '\u0000', utm_content: [] })).status, 201);
    const { rows } = await pool.query<InquiryRow>('select * from public.inquiries order by created_at');
    assert.deepEqual([rows[0].utm_source, rows[0].utm_medium, rows[0].utm_campaign, rows[0].utm_content], ['facebook', 'paid', 'y'.repeat(100), '=HYPERLINK("http://evil")']);
    for (const row of rows.slice(1)) assert.deepEqual([row.utm_source, row.utm_medium, row.utm_campaign, row.utm_content], [null, null, null, null]);
    assert.ok(!JSON.stringify(rows).includes('secret-click-id'));

    const csv = inquiriesCsv([rows[0]]);
    assert.match(csv.split('\r\n')[0], /"Message","Source","Medium","Campaign","Content","Admin notes"/);
    assert.ok(csv.includes(`"'=HYPERLINK(""http://evil"")"`), 'a formula arrives as text');
  });

  test('a tour booking request keeps its labels beside it: staff see them, the guest is not sent them, a retry is the same request', async () => {
    await pool.query(
      `insert into public.booking_vehicles (id, name, type, passenger_capacity, accepting_requests) values ('test-car', 'Test-only car', 'Car', 3, true)
       on conflict (id) do update set passenger_capacity = 3, accepting_requests = true`
    );
    const session = await fetch(`${app.baseUrl}/api/bookings/session`, { method: 'POST', headers: browserHeaders(app, '203.0.113.200') });
    const cookie = session.headers.getSetCookie()[0].split(';')[0];
    const request = {
      tourId: null, pickup: blankLocation('Test pickup address'), destinationId: 'sigiriya', stops: [], tripType: 'one_way',
      departureDate: '2099-10-20', departureTime: '09:00', returnDate: null, returnTime: null, returnPickup: null, returnDropoff: null,
      vehicleId: 'test-car', passengers: 2, contactName: 'Test guest', contactEmail: 'guest@example.test', contactPhone: '+94 770000000', notes: '', termsAccepted: true
    };
    const key = randomUUID();
    const post = (body: unknown, k = key) =>
      fetch(`${app.baseUrl}/api/bookings`, { method: 'POST', headers: { ...browserHeaders(app, '203.0.113.200'), Cookie: cookie, 'Idempotency-Key': k }, body: JSON.stringify(body) });

    const created = await post({ ...request, campaign: { utm_source: ' facebook ', utm_campaign: 'tours', fbclid: 'secret-click-id' } });
    assert.equal(created.status, 201);
    const mine = await created.json();
    assert.equal('campaign' in mine, false, 'the guest is not sent it');
    assert.equal((await post({ ...request, campaign: { utm_source: 'other' } })).status, 200, 'other labels, the same request');
    assert.equal((await post({ ...request, campaign: 'nonsense' }, randomUUID())).status, 201, 'bad labels never refuse it');
    assert.equal((await post(null, randomUUID())).status, 400);

    const staff = await (await fetch(`${app.baseUrl}/api/admin/bookings/${mine.id}`, { headers: withSession(token) })).json();
    assert.deepEqual(staff.campaign, { utm_source: 'facebook', utm_medium: null, utm_campaign: 'tours', utm_content: null });
    const { rows } = await pool.query('select * from public.bookings');
    assert.equal(rows.length, 2);
    assert.ok(!JSON.stringify(rows).includes('secret-click-id'));
    assert.ok(!JSON.stringify(rows.map((r) => r.details)).includes('utm_'));
  });

  test('migration 0035: the columns refuse an empty or long label, keep old rows, and it can run twice', async () => {
    await send(enquiry);
    await pool.query(readFileSync(resolve(import.meta.dirname, '../../db/migrations/0035_campaign_labels.sql'), 'utf8'));
    assert.equal((await pool.query('select 1 from public.inquiries')).rowCount, 1);
    for (const table of ['inquiries', 'bookings']) {
      const { rows } = await pool.query(
        `select count(*)::int as checks from pg_constraint where conrelid = $1::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%utm_%'`,
        [`public.${table}`]
      );
      assert.equal(rows[0].checks, 4, table);
    }
    for (const bad of ['', 'x'.repeat(101)]) await assert.rejects(pool.query('update public.inquiries set utm_source = $1', [bad]), /utm_source/);
  });
});
