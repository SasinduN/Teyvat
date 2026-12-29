// Must be first: points the server at the test database, or refuses to run.
import './test-db';

/**
 * The consent banner and the Meta Pixel in Chrome. Meta's hosts are always answered here, never
 * called: a stand-in for `fbevents.js` drains the queue as the real one does and reports each
 * event as a request to www.facebook.com/tr, with the page's address and the referrer, as the
 * real one adds. So "nothing was sent" and "no personal data" are checked on the requests.
 *
 * Needs `npm run build` and Chrome; skipped otherwise.
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { after, before, describe, test } from 'node:test';

import type { LegalText } from '../../shared/legal/document';
import { createApp } from '../src/app';
import { pool } from '../src/db';
import { legalSite } from '../src/legal';
import { findChrome, launchChrome, saveTheme, type Chrome, type Page } from './chrome';
import { newDecoder, shortfalls } from './contrast-capture';
import { assertConnectedToTestDatabase, createUser, listen, migrateTestDatabase, PASSWORD, resetAuthTables, resetContent, type RunningApp } from './helpers';
import { HOOK_TIMEOUT } from './timeouts';

const executable = findChrome();
const built = existsSync(join(resolve(import.meta.dirname, '..', '..'), 'dist', 'index.html'));
const skip = !executable ? 'no Chrome found; set CHROME_PATH to run these' : !built ? 'no build; run `npm run build` first' : false;

const PIXEL = '1234567890123456';
const finished: LegalText = () => ({ updated: '2027-01-01', intro: 'x', sections: [{ id: 'a', heading: 'A', blocks: ['Text.'] }] });

/** What fbevents.js does, as far as we rely on it: `disablePushState`, the queue, the config script, one image per event. */
const FBEVENTS = `(() => {
  const n = window.fbq;
  const send = (id, ev, rest) => { new Image().src = 'https://www.facebook.com/tr/?' + new URLSearchParams({ id, ev, dl: location.href, rl: document.referrer, rest: JSON.stringify(rest) }); };
  window.__fbCalls = [];
  n.callMethod = (...args) => {
    window.__fbCalls.push(args);
    if (args[0] === 'init') {
      const s = document.createElement('script'); s.src = 'https://connect.facebook.net/signals/config/' + args[1]; document.head.append(s);
      document.cookie = '_fbp=fb.1.1.1; path=/; max-age=1000';
      fetch('https://www.facebook.com/tr/?ev=beacon-check', { method: 'POST', mode: 'no-cors' }).catch(() => {});
    }
    if (args[0] === 'track') send('', args[1], args.slice(2));
    if (args[0] === 'trackSingle') send(args[1], args[2], args.slice(3));
  };
  if (!n.disablePushState) { const push = history.pushState; history.pushState = function () { push.apply(this, arguments); send('', 'PageView-by-itself', []); }; }
  while (n.queue.length) n.callMethod(...n.queue.shift());
})();`;

const RECORDER = `
  window.__csp = [];
  document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(e.violatedDirective + ' ' + e.blockedURI));
  window.__cls = 0;
  new PerformanceObserver((list) => { for (const e of list.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: 'layout-shift', buffered: true });
  // A WhatsApp link would open wa.me in a new tab.
  window.addEventListener('click', (e) => { if (e.target.closest?.('a[href^="https://wa.me"]')) e.preventDefault(); });
`;

interface Tab { page: Page; meta: URL[]; events(): string[] }

describe('the consent banner and the Meta Pixel, in Chrome', { skip, timeout: 6 * 60_000 }, () => {
  let chrome: Chrome;
  let on: RunningApp;
  let off: RunningApp;

  before(async () => {
    migrateTestDatabase();
    await assertConnectedToTestDatabase();
    await resetContent();
    await resetAuthTables();
    await createUser();
    await pool.query("update public.site_settings set whatsapp_number = '94771236478' where id");
    await pool.query(
      `insert into public.booking_vehicles (id, name, type, passenger_capacity, accepting_requests) values ('test-car', 'Test-only car', 'Car', 3, true)
       on conflict (id) do update set passenger_capacity = 3, accepting_requests = true`
    );
    const legal = legalSite({ text: { privacy: finished } });
    on = await listen(createApp({ media: null, bookings: true, metaPixelId: PIXEL, legal }));
    off = await listen(createApp({ media: null, bookings: true, legal }));
    chrome = await launchChrome(executable!);
  }, HOOK_TIMEOUT);

  after(async () => {
    await pool.query("update public.site_settings set palette = 'sunset', whatsapp_number = null where id").catch(() => undefined);
    await pool.query('truncate public.booking_notifications, public.booking_history, public.bookings, public.booking_attempts').catch(() => undefined);
    await pool.query("delete from public.booking_vehicles where id = 'test-car'").catch(() => undefined);
    await chrome?.close();
    await Promise.all([on?.close(), off?.close()]);
    await pool.end();
  }, HOOK_TIMEOUT);

  async function until(page: Page, expression: string, what: string): Promise<void> {
    const end = Date.now() + 15_000;
    while (!(await page.evaluate<boolean>(`(() => { try { return Boolean(${expression}); } catch { return false; } })()`).catch(() => false))) {
      if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
      await sleep(50);
    }
  }

  /** A tab with nothing remembered, unless `keep`. */
  async function open(app: RunningApp, path: string, options: { width?: number; keep?: boolean; ready?: string } = {}): Promise<Tab> {
    const page = await chrome.newPage();
    const width = options.width ?? 1280;
    const meta: URL[] = [];
    await page.send('Page.enable');
    await page.send('Emulation.setDeviceMetricsOverride', { width, height: width < 700 ? 812 : 900, deviceScaleFactor: 1, mobile: width < 700 });
    await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source: RECORDER });
    await page.send('Fetch.enable', { patterns: ['*://*.facebook.net/*', '*://*.facebook.com/*'].map((urlPattern) => ({ urlPattern })) });
    page.on('Fetch.requestPaused', (event) => {
      const { requestId, request } = event as { requestId: string; request: { url: string } };
      const url = new URL(request.url);
      meta.push(url);
      const script = url.pathname.endsWith('/fbevents.js') ? FBEVENTS : '';
      void page
        .send('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: url.hostname.endsWith('.net') ? 'text/javascript' : 'image/gif' }], body: Buffer.from(script).toString('base64') })
        .catch(() => undefined);
    });
    if (!options.keep) {
      await page.send('Network.clearBrowserCookies');
      await page.send('Page.navigate', { url: `${app.baseUrl}/robots.txt` });
      await until(page, `location.pathname === '/robots.txt' && document.readyState === 'complete'`, 'an empty page');
      await page.evaluate('(localStorage.clear(), sessionStorage.clear(), true)');
    }
    await page.send('Page.navigate', { url: app.baseUrl + path });
    await until(page, options.ready ?? `document.querySelector('main h1') && document.querySelector('footer')`, path);
    return { page, meta, events: () => meta.filter((u) => u.pathname.startsWith('/tr') && u.searchParams.get('ev') !== 'beacon-check').map((u) => u.searchParams.get('ev')!) };
  }
  const close = (tab: Tab) => tab.page.send('Page.close').catch(() => undefined);
  const BANNER = `document.querySelector('[data-consent-banner]')`;
  const press = (tab: Tab, label: string) =>
    tab.page.evaluate(`([...document.querySelectorAll('button, a')].find((b) => b.textContent.trim() === ${JSON.stringify(label)}).click(), true)`);
  const settle = () => sleep(700);
  /** Follows a link inside the site, without a page load. */
  async function go(tab: Tab, path: string): Promise<void> {
    await tab.page.evaluate(`(document.querySelector('a[href="${path}"]').click(), true)`);
    await until(tab.page, `document.body.dataset.route === '${path}'`, path);
  }
  async function accept(tab: Tab): Promise<void> {
    await until(tab.page, BANNER, 'the banner');
    await press(tab, 'Accept');
    await until(tab.page, `window.__fbCalls?.some((c) => c[0] === 'trackSingle')`, 'the first event');
    await settle();
  }

  test('no pixel: no banner, no Cookie settings, no request to Meta', async () => {
    const tab = await open(off, '/');
    await settle();
    assert.equal(await tab.page.evaluate<boolean>(`Boolean(${BANNER} || document.querySelector('[data-cookie-settings]') || window.fbq)`), false);
    assert.deepEqual(tab.meta, []);
    await close(tab);
  });

  test('before an answer and after Decline: nothing goes to Meta, on any page or after a reload', async () => {
    const tab = await open(on, '/');
    await until(tab.page, BANNER, 'the banner');
    await go(tab, '/about');
    await tab.page.evaluate(`(document.querySelector('a[href^="https://wa.me/"]').click(), true)`);
    await settle();
    assert.deepEqual(tab.meta, [], 'no answer is not a yes');
    await press(tab, 'Decline');
    await until(tab.page, `!${BANNER}`, 'the banner to go');
    await go(tab, '/tours');
    await tab.page.send('Page.reload');
    await until(tab.page, `document.querySelector('main h1') && document.querySelector('[data-cookie-settings]')`, 'the reload');
    await settle();
    assert.equal(await tab.page.evaluate<boolean>(`Boolean(${BANNER} || window.fbq)`), false, 'remembered');
    assert.deepEqual(tab.meta, []);
    await close(tab);
  });

  test('after Accept: one PageView a page, no automatic events, nothing blocked by the CSP', async () => {
    const tab = await open(on, '/');
    await accept(tab);
    assert.deepEqual(tab.events(), ['PageView']);
    await go(tab, '/about');
    await go(tab, '/tours');
    await settle();
    assert.deepEqual(tab.events(), ['PageView', 'PageView', 'PageView'], 'and none by itself');
    assert.deepEqual(tab.meta.filter((u) => u.searchParams.get('ev') === 'PageView').map((u) => new URL(u.searchParams.get('dl')!).pathname), ['/', '/about', '/tours']);
    const calls = await tab.page.evaluate<unknown[][]>('window.__fbCalls');
    assert.deepEqual(calls.slice(0, 2), [['set', 'autoConfig', false, PIXEL], ['init', PIXEL]], 'no advanced matching, no automatic events');
    assert.ok(tab.meta.some((u) => u.searchParams.get('ev') === 'beacon-check'), 'connect-src lets it send');
    assert.deepEqual([...new Set(tab.meta.map((u) => u.origin))].sort(), ['https://connect.facebook.net', 'https://www.facebook.com']);
    assert.deepEqual(await tab.page.evaluate<string[]>('window.__csp'), []);

    // Remembered: the next visit asks nothing and counts its page.
    const next = await open(on, '/journal', { keep: true });
    await until(next.page, `window.__fbCalls?.some((c) => c[0] === 'trackSingle')`, 'the event');
    await settle();
    assert.equal(await next.page.evaluate<boolean>(`Boolean(${BANNER})`), false);
    assert.deepEqual(next.events(), ['PageView']);
    await close(next);
    await close(tab);
  });

  const SET = `const set = (el, value) => { const proto = el.tagName === 'SELECT' ? HTMLSelectElement : el.tagName === 'TEXTAREA' ? HTMLTextAreaElement : HTMLInputElement; Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(el, value); el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); };`;
  const TYPED = ['Zz Unique Name', 'zz-unique@example.test', '+94 70 555 0199', 'zz unique note', 'Zz pickup street'];
  function noPersonalData(tab: Tab): void {
    for (const url of tab.meta) {
      const sent = decodeURIComponent(url.href.replace(/\+/g, ' ')).toLowerCase();
      for (const value of [...TYPED, '94 70 555 0199', '94705550199', 'zz-unique', 'unique note']) assert.ok(!sent.includes(value.toLowerCase()), `${value} in ${url.href}`);
      assert.ok(!url.searchParams.has('rest') || url.searchParams.get('rest') === '[]', 'an event carries no parameters');
    }
  }

  test('Lead: once, when the enquiry is saved, not when it is refused; with its campaign and nothing typed', async () => {
    const tab = await open(on, '/about?utm_source=facebook&utm_medium=paid&utm_campaign=%20transfers%20&utm_content=%3Cb%3Evideo%3C%2Fb%3E&fbclid=click-id-1');
    await accept(tab);
    // Another page and another link's labels: the visit's first ones stay.
    await go(tab, '/tours');
    await tab.page.send('Page.navigate', { url: `${on.baseUrl}/about?utm_source=newsletter` });
    await until(tab.page, `document.querySelector('[data-inline-inquiry] form') && window.__fbCalls`, 'the form');
    const fill = (email: string) =>
      tab.page.evaluate(`(() => { ${SET} const f = document.querySelector('[data-inline-inquiry] form');
        set(f.querySelector('[name=name]'), ${JSON.stringify(TYPED[0])}); set(f.querySelector('[name=email]'), ${JSON.stringify(email)});
        set(f.querySelector('[name=phone]'), ${JSON.stringify(TYPED[2])}); set(f.querySelector('[name=message]'), ${JSON.stringify(TYPED[3])});
        f.noValidate = true; return true; })()`);
    const send = () => tab.page.evaluate(`(document.querySelector('[data-inline-inquiry] form').requestSubmit(), true)`);
    await fill('not-an-address');
    await send();
    await until(tab.page, `document.querySelector('[data-inline-inquiry] [role=alert]')`, 'the refusal');
    await settle();
    assert.equal(tab.events().filter((e) => e === 'Lead').length, 0, 'refused');
    await fill(TYPED[1]);
    await send();
    await until(tab.page, `document.querySelector('[data-inline-inquiry] [role=status]')`, 'the thank-you');
    await settle();
    assert.equal(tab.events().filter((e) => e === 'Lead').length, 1);
    noPersonalData(tab);
    const { rows } = await pool.query('select utm_source, utm_medium, utm_campaign, utm_content from public.inquiries where email = $1', [TYPED[1]]);
    assert.deepEqual(rows, [{ utm_source: 'facebook', utm_medium: 'paid', utm_campaign: 'transfers', utm_content: '<b>video</b>' }]);
    await close(tab);
  });

  test('Admin shows where the enquiry came from as text, and nothing on /admin reaches Meta', async () => {
    await pool.query("update public.inquiries set utm_content = '<img src=x onerror=window.__xss=1>' where email = $1", [TYPED[1]]);
    // Consent was given in the test before; the admin still has none of it.
    const tab = await open(on, '/admin/login', { keep: true, ready: `document.querySelector('#admin-email')` });
    assert.equal(await tab.page.evaluate<string>(`JSON.parse(localStorage.getItem('site:consent:v1')).choice`), 'accepted', 'precondition');
    await tab.page.evaluate(`fetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'admin@example.test', password: ${JSON.stringify(PASSWORD)} }) }).then((r) => r.status)`);
    await tab.page.send('Page.navigate', { url: `${on.baseUrl}/admin/inquiries` });
    await until(tab.page, `[...document.querySelectorAll('button')].some((b) => b.textContent.includes(${JSON.stringify(TYPED[0])}))`, 'the inbox');
    await tab.page.evaluate(`([...document.querySelectorAll('button')].find((b) => b.textContent.includes(${JSON.stringify(TYPED[0])})).click(), true)`);
    await until(tab.page, `document.querySelector('[data-campaign]')`, 'Came from');
    assert.equal(await tab.page.evaluate<string>(`document.querySelector('[data-campaign]').textContent`), 'Source: facebook · Medium: paid · Campaign: transfers · Content: <img src=x onerror=window.__xss=1>');
    await settle();
    assert.equal(await tab.page.evaluate<boolean>(`Boolean(window.__xss || window.fbq || ${BANNER})`), false);
    assert.deepEqual(tab.meta, []);
    await close(tab);
  });

  test('Contact: once for each WhatsApp tap; Schedule: once, when a tour booking request is saved', async () => {
    const tab = await open(on, '/booking?tour=island-in-7-days', { ready: `document.querySelector('#booking-tour')?.value === 'island-in-7-days'` });
    await accept(tab);
    await tab.page.evaluate(`(document.querySelector('[data-whatsapp-button]').click(), true)`);
    await settle();
    assert.deepEqual(tab.events(), ['PageView', 'Contact']);

    await tab.page.evaluate(`(() => { ${SET}
      const by = (label) => document.getElementById([...document.querySelectorAll('label')].find((l) => l.textContent.trim() === label).htmlFor);
      set(by('Pickup location'), ${JSON.stringify(TYPED[4])});
      set(document.querySelector('#departure-date'), '2099-10-20'); set(document.querySelector('#departure-time'), '09:00');
      set(document.querySelector('#contact-name'), ${JSON.stringify(TYPED[0])}); set(document.querySelector('#contact-email'), ${JSON.stringify(TYPED[1])});
      set(document.querySelector('#contact-phone'), ${JSON.stringify(TYPED[2])}); set(document.querySelector('#booking-notes'), ${JSON.stringify(TYPED[3])});
      return true; })()`);
    await tab.page.evaluate(`(() => { const form = document.querySelector('form.booking-grid');
      const car = [...form.querySelectorAll('input[type=radio], button, option')].find((el) => el.value === 'test-car' || el.closest('label')?.textContent.includes('Test-only car') || (el.tagName === 'BUTTON' && el.textContent.includes('Test-only car')));
      if (car.tagName === 'OPTION') { car.parentElement.value = 'test-car'; car.parentElement.dispatchEvent(new Event('change', { bubbles: true })); } else car.click();
      form.querySelector('input[type=checkbox][required]').click(); return true; })()`);
    await sleep(100);
    await tab.page.evaluate(`(document.querySelector('form.booking-grid').requestSubmit(), true)`);
    await until(tab.page, `[...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Send booking request')`, 'the review');
    assert.ok(!tab.events().includes('Schedule'), 'not on review');
    await press(tab, 'Send booking request');
    await until(tab.page, `document.querySelector('.booking-card[role=status]')?.textContent.includes('Reference')`, 'the receipt');
    await settle();
    assert.deepEqual(tab.events(), ['PageView', 'Contact', 'Schedule']);
    noPersonalData(tab);
    await close(tab);
  });

  test('never on the unsubscribe page, nor straight after it: its token must not reach Meta', async () => {
    const token = '00000000-0000-4000-8000-00000000abcd';
    const first = await open(on, '/');
    await accept(first);
    await close(first);
    const tab = await open(on, `/unsubscribe?token=${token}`, { keep: true });
    await settle();
    await go(tab, '/about');
    await settle();
    // A full page load from there carries its address as the referrer.
    await tab.page.send('Page.navigate', { url: `${on.baseUrl}/unsubscribe?token=${token}` });
    await until(tab.page, `document.querySelector('[data-unsubscribe]')`, 'unsubscribe');
    await tab.page.evaluate(`(location.assign('/tours'), true)`);
    await until(tab.page, `location.pathname === '/tours' && document.querySelector('footer')`, 'tours');
    assert.ok((await tab.page.evaluate<string>('document.referrer')).includes(token), 'precondition: the referrer has it');
    await settle();
    assert.deepEqual(tab.meta, []);
    await close(tab);
  });

  test('Cookie settings: opens the banner with focus, Decline deletes the cookies and stops it', async () => {
    const tab = await open(on, '/about');
    await accept(tab);
    assert.match(await tab.page.evaluate<string>('document.cookie'), /_fbp=/, 'precondition');
    await tab.page.evaluate(`(document.querySelector('[data-cookie-settings]').focus(), document.querySelector('[data-cookie-settings]').click(), true)`);
    await until(tab.page, `document.activeElement === ${BANNER}`, 'focus in the banner');
    assert.match(await tab.page.evaluate<string>(`${BANNER}.textContent`), /You accepted them before\./);
    // Accept again: closed, focus back, and not another page view.
    const before = tab.events().length;
    await press(tab, 'Accept');
    await until(tab.page, `!${BANNER} && document.activeElement?.matches('[data-cookie-settings]')`, 'focus back on the button');
    await settle();
    assert.equal(tab.events().length, before);

    await tab.page.evaluate(`(window.__sameDocument = true, document.querySelector('[data-cookie-settings]').click(), true)`);
    await until(tab.page, BANNER, 'the banner');
    await press(tab, 'Decline');
    await until(tab.page, `!window.__sameDocument && document.querySelector('[data-cookie-settings]')`, 'the page without the script');
    const sent = tab.meta.length;
    await go(tab, '/tours');
    await settle();
    assert.equal(tab.meta.length, sent, 'nothing after Decline');
    assert.doesNotMatch(await tab.page.evaluate<string>('document.cookie'), /_fb/);
    assert.equal(await tab.page.evaluate<boolean>('Boolean(window.fbq)'), false);
    await close(tab);
  });

  test('the banner: right after the skip link for the keyboard, equal buttons, a labelled region, no layout shift', async () => {
    const tab = await open(on, '/about');
    await until(tab.page, BANNER, 'the banner');
    await settle();
    const tabKey = async () => {
      for (const type of ['keyDown', 'keyUp']) await tab.page.send('Input.dispatchKeyEvent', { type, key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
      return tab.page.evaluate<string>('document.activeElement.textContent.trim()');
    };
    assert.equal(await tabKey(), 'Skip to content');
    assert.equal(await tabKey(), 'Privacy Policy');
    assert.equal(await tabKey(), 'Accept');
    assert.equal(await tabKey(), 'Decline');
    const look = await tab.page.evaluate<{ sizes: string[]; styles: string[]; label: string; cls: number; h1: number }>(`(() => {
      const [a, b] = ${BANNER}.querySelectorAll('button'); document.activeElement.blur();
      const size = (e) => { const r = e.getBoundingClientRect(); return Math.round(r.width) + 'x' + Math.round(r.height); };
      const style = (e) => { const s = getComputedStyle(e); return [s.backgroundColor, s.color, s.fontWeight, s.fontSize, s.borderColor].join('|'); };
      return { sizes: [size(a), size(b)], styles: [style(a), style(b)], label: ${BANNER}.getAttribute('aria-label'), cls: window.__cls, h1: document.querySelectorAll('h1').length }; })()`);
    assert.equal(look.sizes[0], look.sizes[1]);
    assert.ok(Number(look.sizes[0].split('x')[1]) >= 44);
    assert.equal(look.styles[0], look.styles[1], 'neither answer stands out');
    assert.equal(look.label, 'Advertising cookies');
    assert.equal(look.h1, 1);
    assert.ok(look.cls < 0.001, `CLS ${look.cls}`);
    await tab.page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    await close(tab);
  });

  // On a phone the slideshow's arrows are at the very bottom, where the question has to be until it's answered.
  for (const [width, path] of [[375, '/'], [375, '/explore'], [375, '/booking'], [375, '/tours/island-in-7-days'], [1280, '/'], [768, '/']] as const) {
    test(`${width} px, ${path}: the floating, booking and slideshow buttons are clear of the banner, at the top and at the end`, async () => {
      const tab = await open(on, path, { width });
      await until(tab.page, BANNER, 'the banner');
      for (const end of [false, true]) {
        await tab.page.evaluate(`(document.documentElement.style.scrollBehavior = 'auto', window.scrollTo(0, ${end ? 'document.body.scrollHeight' : 0}), true)`);
        await sleep(1200);
        const found = await tab.page.evaluate<{ covered: string[]; banner: { top: number; bottom: number }; nav: number; overflow: boolean }>(`(() => {
          const b = ${BANNER}.getBoundingClientRect();
          const shown = [...document.querySelectorAll('[data-floating-actions] a, [data-hero-booking], ${width < 700 ? '' : '.te-hero-controls button, '}.ride-bar button, .te-scroll-top, [data-cookie-settings]')].filter((e) => { const s = getComputedStyle(e); const r = e.getBoundingClientRect(); return s.visibility !== 'hidden' && Number(s.opacity) > 0 && r.width > 0 && r.bottom > 0 && r.top < innerHeight; });
          return { covered: shown.filter((e) => { const r = e.getBoundingClientRect(); return r.top < b.bottom && r.bottom > b.top && r.left < b.right && r.right > b.left; }).map((e) => e.className + ' ' + e.textContent.trim()),
            banner: { top: b.top, bottom: b.bottom }, nav: document.querySelector('.te-nav').getBoundingClientRect().bottom, overflow: document.documentElement.scrollWidth > innerWidth }; })()`);
        assert.deepEqual(found.covered, [], end ? 'at the end' : 'at the top');
        if (path === '/' && !end) {
          const met = await tab.page.evaluate<boolean>(`(() => { const a = document.querySelector('[data-hero-booking]').getBoundingClientRect(); const b = document.querySelector('[data-whatsapp-button]').getBoundingClientRect(); return a.top < b.bottom && a.bottom > b.top && a.left < b.right && a.right > b.left; })()`);
          assert.equal(met, false, 'WhatsApp, risen above the banner, is not on Book a ride');
        }
        assert.ok(found.banner.bottom <= (width < 700 ? 812 : 900) && found.banner.top > found.nav + 200, `${JSON.stringify(found.banner)}: on the screen, and most of the page still shows`);
        assert.equal(found.overflow, false);
      }
      await close(tab);
    });
  }

  test('AA contrast in all six theme sets, on a phone and a desktop', async () => {
    const decoder = await newDecoder(chrome);
    const found: string[] = [];
    for (const palette of ['sunset', 'emerald', 'ocean']) {
      await pool.query('update public.site_settings set palette = $1 where id', [palette]);
      for (const theme of ['light', 'dark'] as const) {
        for (const width of [1280, 375]) {
          const tab = await open(on, '/no-such-page', { width });
          await saveTheme(tab.page, theme);
          await tab.page.send('Page.reload');
          await sleep(300);
          await until(tab.page, `${BANNER} && document.querySelector('main h1')`, 'the banner');
          assert.deepEqual(await tab.page.evaluate<string[]>(`[document.documentElement.dataset.palette, document.documentElement.dataset.theme]`), [palette, theme]);
          await tab.page.evaluate('document.fonts.ready.then(() => true)');
          for (const line of await shortfalls(tab.page, decoder, { roots: '[data-consent-banner]', viewportHeight: width < 700 ? 812 : 900 })) found.push(`${palette} ${theme} ${width}: ${line}`);
          await close(tab);
        }
      }
    }
    assert.deepEqual(found, []);
  });
});
