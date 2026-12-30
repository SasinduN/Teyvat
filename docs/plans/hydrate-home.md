# Home's phone LCP: hydrate the first screen, or preload the accent font

Handoff Task 15, Part B. **A plan only: nothing is built.** It decides how to finish #79
(`docs/plans/server-rendered-headers.md` on that branch), which is parked because its handover test
found a real defect.

**Recommendation: preload the accent font (option 2).** It is one line in the page's head, and it
removed the defect in every run measured. Keep hydration (option 1) as the fallback, for the reasons
under "When to come back to hydration".

## The defect

On phones the home headline can count as the largest paint (LCP) twice: once when the server's HTML
paints, and again when React replaces it. The second is later, so it becomes the score.

React's copy counts only because it is 0.6% larger (53,303 px² against 53,001), and it is larger only
because a font arrived in between.

**That font is Allura, not Playfair Display** (a correction to Reply 14 in the handoff file):

- The headline uses two fonts: Playfair for most of it, and Allura for the accent words ("Sri Lanka,").
- `index.html` already preloads Playfair on every page, and it arrives before the first paint.
- Allura isn't preloaded. The browser asks for it only after the stylesheet, so it lands about 0.5 s
  after the first paint on slow 4G. The fallback for those words is slightly narrower.

## What was measured

#79's branch, built and served locally, at 375 px and pixel ratio 3, with the hero photo blocked so
that the headline is always the LCP. "Final LCP" is the last entry Chrome reports.

| Connection, CPU | #79 as it is: second LCP | Final LCP | With Allura preloaded: second LCP | Final LCP |
|---|---|---|---|---|
| Slow 4G, 4× slower | 4 of 4 runs | about 2.8 s | 0 of 4 | about 1.4 s |
| Fast 4G, 4× slower | 4 of 4 | about 1.3 s | 0 of 4 | about 0.5 s |
| Slow 3G, 4× slower | 2 of 2 | about 8.5 s | 0 of 2 | about 4.0 s |
| No limit, 4× slower (what CI runs) | 2 of 8 | 0.4 to 1.0 s | 0 of 8 | about 0.4 s |
| No limit, full speed | 4 of 4 | about 0.3 s | 0 of 4 | about 0.13 s |

**The cost:** the first paint is later on slow connections, because the font shares the line with the
stylesheet: about 0.2 s on slow 4G and 0.4 s on slow 3G.

These are local numbers, so they compare the two versions with each other. They don't predict
production's.

## Option 1: hydrate the first screen

React would attach to the server's headline instead of replacing it. Chrome doesn't report the same
element a second time, so a later font can't create a new LCP.

**How it would work**

1. The server renders the real app tree (`App`, `PublicLayout`, `HomePage`) for `/`, not a separate
   first-screen tree. Hydration needs the same tree on both sides, including its Suspense boundaries.
2. Everything below the first screen is behind one gate, `useFirstRender()`, built on
   `useSyncExternalStore` with a server value of "first render". On the server and during hydration
   the gate renders nothing. Straight after, React renders again and adds the sections, the footer,
   the dialogs, the floating buttons and the consent banner.
3. `main.tsx` waits for the content and home's chunk, as #79 does now, then calls `hydrateRoot` for
   a server-rendered page and `createRoot` for every other page.

**What can differ between the server and the browser**

| What | Why it differs | How it would be handled |
|---|---|---|
| Theme (light or dark) | Saved in the browser; the server doesn't know it | `theme-init.js` sets it on `<html>`, outside React's root. The toggle's icon and label use a server value first, then update. |
| Colour theme and the site's text size | Settings the server already writes on `<html>` | Outside React's root: nothing to do. |
| The admin's own text size | Saved in the browser | Admin only, and the admin is never server-rendered. |
| Wishlist count | Saved in the browser | #79 already gives it a server value (nothing saved). It updates after hydration. |
| Consent banner | Depends on the saved answer and the previous page | Behind the gate, so it is never in the server's HTML. |
| Campaign labels, the Meta Pixel | Browser only | They run in effects, never while rendering. |
| Dates (the footer's year, When to go's month) | Server and visitor can be in different months or years | The footer is behind the gate. Home's first screen shows no date. |
| WhatsApp link | Built from the page's address | Floating buttons: behind the gate. |
| Reduced motion | A device setting | The hero uses it only in effects. A test would keep it so. |
| Phone or desktop photo | Chosen by width | The `<picture>` from #84 is plain HTML: the browser chooses, not React. |
| Content edited between the page and `/api/content` | Two requests, a moment apart | A real mismatch, and rare. React redraws the page (below). |
| Browser extensions and in-page translation | They change the HTML before React runs | React 19 tolerates many of them. Otherwise it redraws. |

**If hydration fails for a visitor:** React 19 throws away the server's markup up to the nearest
Suspense boundary, or the whole page if there isn't one, and draws it again in the browser. The page
still works. The visitor may see a flash, and the LCP is then the late one, as today.
`onRecoverableError` would report it to the console without any page content. In production we would
not hear about it.

**How the test would prove it:** mark the server's `h1` before the app runs, then check after the
handover that the same element is still in the page. Check that no LCP entry comes after the
handover, that the console has no hydration warning, and that a forced mismatch still ends in a
working page.

**Cost and risk**

- `App`, `PublicLayout`, `HomePage`, `SiteFrame`, `main.tsx` and the server entry all change.
- From then on, every component in the first screen has to render the same on both sides. A small
  later change can break that without anyone seeing it: the page still looks right, only slower.
- It reverses the "never hydration" rule the first plan was approved on.

## Option 2: preload Allura on home (recommended)

If the accent font is there before the first paint, the server's headline is already full size, and
React's copy isn't larger.

**The change, on #79's branch**

1. The server adds one line to home's head, next to the photo's preload:
   `<link rel="preload" as="font" type="font/woff2" href="…allura….woff2" crossorigin>`.
2. Only on `/`, only when the server sent the first screen, and only when the headline has accent
   words (`heroHeadlineParts` and `accentable` already decide that). A headline with none doesn't
   use Allura.
3. The file's name comes from the build, so it can't go stale. No new host, so the CSP is unchanged.
4. The comment in `index.html` says preloading Allura "cost the home page more than it gave". That
   was measured before #79, when the headline waited for React anyway. It stays true for every other
   page. The comment gets this exception.

**How the test proves it.** `browser-ssr-handover` keeps its check as it is: every LCP entry must come
before React takes over. It gets stricter in three ways:

- it runs on slow 4G as well as with no network limit, because the defect shows every time there and
  only sometimes in CI today;
- it repeats each case three times;
- a second test holds Allura back until after the handover and expects the late LCP. That proves the
  check can still fail, so a future change can't quietly switch it off.

**What it doesn't guarantee.** A preload is a head start, not a promise. If Allura fails or arrives
after the first paint, the late LCP comes back, which is no worse than #79 today. The visitor sees the
headline early either way.

## Side by side

| | 1. Hydrate | 2. Preload Allura |
|---|---|---|
| Removes the late LCP | Always, unless hydration fails | In all 22 runs measured, not guaranteed |
| First paint on slow 4G | Unchanged | About 0.2 s later |
| Files changed | About 8, including the app's root | About 3 |
| New rule for later work | Every first-screen component must match on both sides | None |
| If it goes wrong | A flash and a redraw | The same as #79 today |

## When to come back to hydration

- Production's Lighthouse still shows the headline's LCP at the handover after #79 ships.
- The accent words move to a font that is too large to preload.
- We want buttons (search, the menu, the theme) to work sooner. Neither option does that.

## Steps, if approved

1. Merge `main` into #79's branch. It also has to take #84's `<picture>`, #83's banner and #81's
   `features`, since #79 moved the content queries into `loadSiteContent`.
2. Add the preload, and extend the tests as above.
3. Run the affected tests, push, and take #79 out of draft once CI is green.
4. Sasindu runs Lighthouse on production before and after merging (Reply 12 has the command).

## Questions for Sasindu

1. Option 2, as recommended?
2. Is a first paint about 0.2 s later on slow 4G acceptable, for a final LCP about 1.4 s earlier?

## Outcome (30 December 2026)

Option 2 was approved and built in #79. **It made the late LCP rare, not impossible:** 2 of 78 phone
loads with the CPU 4× slower, locally (the 22 runs above were too few to show it). In the one that was
recorded, the font files had arrived by about 490 ms, but the first paint, at 884 ms, still used a
fallback font.

**What is no longer promised:** that no visitor gets a late LCP. When a font is applied after the first
paint, React's headline still counts again. That visitor sees the headline early all the same, and the
score is no worse than when every headline waited for React.

**What `browser-ssr-handover` checks instead:**

- When the first paint uses the page's fonts, React taking over adds no later LCP and no shift.
- For a whole load with nothing held, total CLS is under 0.01. Text can move 4 to 7 px when a DM Sans
  weight that isn't preloaded arrives.
- The late LCP does come back when the accent font arrives after the first paint.

**Hydration stays the fallback,** for the reasons under "When to come back to hydration".
