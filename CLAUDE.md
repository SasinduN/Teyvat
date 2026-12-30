# CLAUDE.md

The Sri Lanka tours site: the public site (`/`) and its admin panel
(`/admin`). Vite + React 19 client, plus an Express API in `server/` backed by
Railway Postgres, with images on Cloudflare R2. Both are served from one
origin. The move off Supabase is finished (phases 1–7). Setup and commands are
in `README.md`; the schema is in `docs/SCHEMA.md`.

- **Restore:** `docs/RESTORE.md` (Railway PITR); from a `npm run db:backup` dump,
  `docs/runbooks/restore-from-backup.md`.
- **Rotate the Postgres password:** `docs/runbooks/rotate-postgres-password.md`.
- **What's left before go-live:** `docs/LAUNCH-CHECKLIST.md` (decisions only
  people can make).

This repo is public. Never put secrets, connection strings, or passwords in
this file or anywhere else in git.

## Phase plan

| Phase | Scope | Status |
|---|---|---|
| 1 | Railway Postgres, migration runner, `site_settings` | done (`11d77e2`) |
| 2a | Express API, shared types, `GET /api/content` | done (`d50988d`) |
| 2b | Public site reads `/api/content`: hero slides, pillars, site settings, spotlight from `featured` | done |
| 3 | Auth on our own `users` / `sessions` tables (replaces Supabase Auth) | done |
| 4 | Admin CRUD endpoints (replaces Supabase queries in `src/admin`) | done |
| 5 | Image uploads to Cloudflare R2 (replaces Supabase Storage) | done |
| 6 | Inquiries endpoints: public submit and admin inbox | done |
| 7a | Clean-up: README/SCHEMA rewrite, CI, security headers, error boundaries, restore guide | done |
| 7b | Launch decisions: `docs/LAUNCH-CHECKLIST.md` | owner's checklist |
| 8a | Real pages and links: routes, layout, page types, code splitting (`docs/plans/phase-8-pages.md`) | done |
| 8b | Server side of phase 8: head tags, 404 status, 301s, sitemap, robots | done (#8) |
| R | Redesign: #12 redone in PRs 0–5 (`docs/plans/redesign-redo.md`) | done (#17, #19, #22, #23, #24, #26) |
| R+ | #12 parity: glass, buttons, header, Explore and planner markup (`docs/reviews/pr12-parity.md`) | done (#28) |
| R++ | Dialogs keep focus (#27) and the scrollbar's space (#30); `llms.txt` (#29); wrap-up docs (#31); Explore's header and map framing (#32) | done |
| C | Tests and CI: steadier timing test (#18), a fresh schema per test file (#20), the WhatsApp test's diagnostic (#21), Postgres from AWS's mirror (#25) | done |
| F | The friend import (`docs/reviews/friend-import.md`): A design, B photos, C bookings behind a flag | done (#33, #34, #35) |
| L | Local runs never use production (`shared/database-target.ts`) | done (#36) |
| P | After the import: maps and photos (#37, #41, #42, #44); Book Your Ride (#38, #39, #45); the WhatsApp button (#40) | done |
| A | Admin login: show/hide password, attempts left, a live lock countdown | done (#46) |
| M | Photos in `public/assets/` moved to R2, with `srcset` (A); the files removed once the audit was clean (B) | done (#49, #50) |
| T | Typography: DM Sans self-hosted, one rem scale, the admin's text size (0019) | done (#47) |
| E | Editorial, photo-led redesign, stats in Admin → Settings (0021), `docs/reviews/generic-ui-audit.md` | done (#52) |
| W | Wishlist: saved in the visitor's browser only, `/wishlist`, sent through the enquiry form | done (#53) |
| H | Header groups (Discover, About), floating buttons that stay on screen, the wishlist's badge, the fake local WhatsApp number | done (#54) |
| S | Floating buttons hold still while scrolling, moving only for the hero, map, scroll-to-top and footer | done (#55) |
| G | When to go: best months per destination, a month slider and map on `/when-to-go`, the monsoon explainer (`docs/reviews/when-to-go-sources.md`) | done (#56) |
| N | Nearby attractions: `attractions` (0023), the Nearby cards, small map markers, search, the wishlist; six new destinations and 30 attractions researched, imported as drafts by `npm run content:import` (`docs/reviews/places-sources.md`) | done (#57) |
| B | Rebrand (the name, tagline and legal name are in `shared/brand.ts`): one brand source (`shared/brand.ts`, Admin → Settings, 0024), the wordmark and SL favicon, JSON-LD, `/site.webmanifest`, seed text (0025), `npm run brand:audit`, `npm run screenshots -- --brand` | in review |
| Q | Bug and performance audit (`docs/reviews/audit-2026-11.md`): the `<body>` shift, compression, `/api/content` and header photos preloaded, `browser-hero-contrast`'s hang | done (#62) |
| V | Ride page redesign (`docs/plans/ride-vehicle-picker.md`): vehicle categories (0027), the card picker, the passenger stepper, the phone bar, and the hero's "Book a ride" slide and button | done (#65) |
| V+ | The buses (0028: AC Bus 1–20, Bus 1–52, bags per passenger) and the sketch-style icon set (plan, part 11) | done (#66) |
| V++ | The Mini Lorry: goods mode on `/booking` (0029, plan part 12) | done (#67) |
| TS | Tours on phones: a row to swipe, with a counter, dots and arrows (`docs/plans/tours-swipe-row.md`) | done (#68) |
| TC | Tour categories (`docs/plans/tour-categories.md`): 0030, `/tours` row, a page per category, the Tours menu, the tailor-made card (PR 1); new tour drafts through `content:import` (PR 2) | done (#69, #70) |
| R2 | Move R2 to the client's Cloudflare account: `images.serendibluxetours.com` always allowed, `R2_PREVIOUS_PUBLIC_BASE_URL`, `media:rebase` covers the credits, `docs/runbooks/move-r2-to-client.md` | done (#63); moved in production 22 Nov 2026 |
| CH | One host: a page on www or `*.up.railway.app` gets a 301 to `PUBLIC_SITE_URL` (`server/src/canonical-host.ts`) | done (#71) |
| BT | The client's logo, three colour themes, the new font mix (`docs/plans/brand-themes.md`): PR A the logo and fonts (colours stay Emerald); PR B the themes and the admin picker | done (#72, #73) |
| CI2 | CI's Postgres image from the Actions cache, pinned by digest (`PG_IMAGE_DIGEST`), pulled from three registries only on a miss: no more runs lost to pull limits | done (#74) |
| AP | Admin → Appearance (handoff Task 7): the theme picker as a top-bar panel, plus a default mode for first visits (`site_settings.default_mode`, 0033) | done (#76) |
| BE | Booking emails (handoff Task 13): the traveller and the business get separate ones (0034), several `NOTIFY_EMAIL_TO` addresses, Admin → Bookings' Delete | done (#80) |
| LP | Legal pages (handoff Task 13): `/privacy` and `/terms`, drafts hidden in production until the client's questions are answered | done (#81) |
| LA | The client's answers in the legal pages, open enquiries and bookings deleted 12 months after the last change and the trip, no licence claims (handoff Task 14) | done (#82) |
| AD | Ad measurement (handoff Task 12, Part B): the Meta Pixel behind a consent banner, and campaign labels on enquiries and tour booking requests (0035) | done (#83) |
| PI | Phone photos (handoff Task 15, Part A): about 200 kB at most on screens under 768 px, for uploads and photo sets (`media_phone_files`, 0036, `npm run images:phone-files`) | done (#84) |
| SSR | Server-rendered first screens (`docs/plans/server-rendered-headers.md`): PR 1 the plumbing and home; PR 2 every other page's header | in review (PR 1) |

Update the Status column when a phase lands.

### Notes

- **The logo** (`docs/plans/brand-themes.md`): the client's emblem (sun, Sigiriya, elephant)
  beside the name as live text (`LogoMark`, `Logo`, `BrandEmblem`), never the artwork's maroon
  lettering. The originals are Canva SVGs wrapping a PNG, kept in `design/brand/` and never
  shipped; `npm run brand:assets` (`scripts/brand-assets.ts`, `sharp`, dev only) makes
  `public/brand/` (emblem 1x to 3x, favicon, iOS and manifest icons, the email logo, the
  default share image), each within its budget (`shared/brand-files.ts`, `brand-assets.test`).
  On dark ground the emblem has a soft ivory circle behind it (`--emblem-backing`). In a
  header narrower than 40rem it sits above the name, like a crest, so the controls fit.
- **Images:**
  - Every form uses `ImagePicker` / `ImageListPicker`
    (`src/admin/components/ImagePicker.tsx`): upload, library or URL.
  - Nothing is deleted from R2 automatically; only a library delete removes
    an object.
  - Public photos go through `TravelImage`: on phones it offers only a photo's phone files
    (`shared/phone-photos.ts`), and the head's preload must match it (`browser-phone-photos`, `phone-files`).
  - Image URLs must be on the allow-list in `shared/image-hosts.ts` (Unsplash,
    R2's custom domain `images.` on the brand's domain, the R2 origin, and
    `R2_PREVIOUS_PUBLIC_BASE_URL`'s during a move). The same list builds the CSP's
    `img-src`; every caller goes through `imageOriginsFor` (`media.ts`).
  - `media:rebase` moves every URL that starts with the old base: `media` (photo
    sets too), every image column (`STORED_IMAGE_COLUMNS`: the content fields plus
    `OTHER_IMAGE_COLUMNS`, today `booking_vehicles.image_url`) and `image_credits`,
    then reports any column in any table still mentioning it. Idempotent;
    `--dry-run`, `--verify-files`. A `content:import` draft nobody saved stays
    unsaved (`content_imports` follows). An image column outside the content tables
    goes in `OTHER_IMAGE_COLUMNS`: `media-rebase.test` fails until it does.
  - The Wikimedia photos from 0010 were copied into R2 (`npm run
    images:import`); 0013 puts any leftover back on its seed photo.
  - The owner-authorized exact-location rule (2026-10-14) pins the 20 known
    destination covers through `shared/public-photos.ts` for both public
    content and head tags. Saved primary-image choices for those IDs are
    overridden on public reads; admin rows and curated galleries remain intact.
    Other photos come from the rows with existing guarded seed corrections;
    do not add independent overrides in mappers or head tags. Credits are `image_credits`
    (keyed by URL), shown on `/photo-credits`, edited in *Admin → Photo
    credits*.
  - **Photo sets** (0020): one photograph at several widths, `media.photo_key`
    and `width`. `photoResolver(sets)` picks the R2 file. A photo with no set, as
    in local and CI databases, shows what its row stores, or
    `/images/photo-unavailable.svg` if the row stores nothing. `TravelImage` renders
    `srcset` and `sizes`; only `fullWidth` heroes may load 1920 px, and Jaffna's and
    Udawalawe's 1920 px files (upscaled) are never offered. The library lists a set
    once and deletes it whole.
- **CSP** (`server/src/security-headers.ts`):
  - `script-src 'self'`: no inline scripts, no `eval`.
  - Anything the admin loads imports Zod from `shared/zod.ts` (jitless);
    importing `'zod'` directly brings back an `eval` probe the CSP reports.
  - A new external host needs asking about first (Standing rules), then adding
    to the CSP; `server/test/browser-csp.test.ts` fails until it is.
- **Type** (`src/styles/tokens.css`, `fonts.css`, `docs/plans/brand-themes.md`):
  - Three fonts, self-hosted through `@fontsource` (Latin only, no italics, no font CDN):
    DM Sans 400 to 700 for text, nav, buttons and forms; Playfair Display 600 for
    headings and the wordmark (`--font-heading`, `--font-wordmark`); Allura 400 only for
    accent words (`--font-accent`). A new weight is a new `@font-face`.
  - Preloaded (`index.html`): DM Sans 400 and Playfair 600 (without Playfair's, every page's
    LCP came later in Lighthouse). Not Allura, which swaps in over its measured
    fallback, except on home: Express preloads it with the server's first screen (`accentFontPreload`).
  - One heading weight ships: headings have `font-synthesis-weight: none` (a `font-bold`
    heading uses 600, never a faked bold) and lining figures.
  - **Accent words** go only through `<Accent>` (`.te-accent`): in a heading, at most 24
    characters, at least 2rem, at most two on a page, never nav, buttons, forms, prices or
    badges. Today: the hero's first part ("Sri Lanka,", `accentable`), "Plan *your trip*",
    "Explore *Sri Lanka*". `browser-typography` checks every page type and the source.
  - **Fallback faces** (`fonts.css`) carry the web fonts' measurements per local serif
    (Georgia; Times New Roman or Liberation Serif; DejaVu Serif), and the wordmark has its own,
    measured on "SERENDIB LUXE": a late font changes letter shapes, never line breaks or
    widths. `browser-font-swap` holds the fonts back a second and expects CLS 0. Redo the
    numbers if a font file changes (the method is in `fonts.css`).
  - Tailwind's `text-*` sizes are redefined in `@theme` (`tokens.css`), so
    `text-xs` is 13 px (labels, badges), `text-sm` 15 px (cards, descriptions),
    `text-base` 16 to 17 px, and `text-xl` and up are the `--heading-*`
    `clamp()` scale. No `text-[11px]`, no `font-size` in px:
    `browser-typography` greps for both.
  - Long text is `.te-prose` (16 to 18 px, about 70 characters a line).
  - Inputs are `--type-input`, never under 16 px at any text size: iPhones
    zoom into smaller ones.
- **Text size** (Admin → Settings, `site_settings.text_size`, `shared/text-size.ts`):
  - 100, 110 or 120. Express writes `data-text-size` on `<html>` in every
    page (`injectTextSize`), and a rule in `index.css` sets the root font-size.
    An attribute, not an inline style: no CSP change, no flash.
  - Sizes in rem follow it; so must anything holding text. A fixed height in px
    around text clips at 120%: use `min-h-[…rem]`.
  - The header's links are a container query in rem (`.te-nav-links`), so they
    hand over to the menu button when they don't fit, at any size: the full
    header from about 1100 px at 100% and 1280 px at 110%, with compact
    buttons. Links added to the header can need a higher threshold:
    `browser-text-size` measures it.
  - Body text on phones is never under 16 px: the smallest setting is 100%.
  - `browser-text-size` audits every page type at 120%, three widths, both
    themes (`text-audit.ts`): sideways overflow, clipping, overlaps, cut-off
    placeholders. It measures text rectangles, because `body { overflow-x:
    hidden }` hides the overflow a scroll check would see.
- **Glass and buttons** (#12 parity, `docs/reviews/pr12-parity.md`):
  - Glass is `src/styles/glass.css`: `.glass` plus `--inverse`, `--strong`,
    `--subtle`, `--round`, `--3d` (edge light and the same-origin grain
    `/images/glass-noise.svg`) and `--card`. It's solid where
    `backdrop-filter` is missing or reduced transparency is on.
  - Write `-webkit-backdrop-filter` (and any `-webkit-` twin) *before* the
    standard property. The build (Lightning CSS) keeps only the last of the
    pair, and Chrome and Firefox ignore the prefixed one: in the other order
    no glass blurred outside Safari. `browser-glass` checks it.
  - Buttons are `.te-button` with `--primary`, `--secondary`, `--outline` or
    `--icon` (`index.css`): flat, softly rounded (icons round). Primary is
    the green with white text everywhere, photos included (mint with dark
    text in the dark theme); secondary is a sky tint on the page and a light
    edge on photos and dark sections. No gold Tailwind fills for buttons.
  - The header (`.te-nav`) is the page's own colour, 96% with a 24 px blur
    (#32: what scrolls under it is never readable), solid with reduced
    transparency. Only over the home photo at the top is it clear. Page
    headers (`PageHero`) start below it.
  - Cards: `src/styles/cards.css` (`.te-content-card`, badges, and the
    photo-first `.destination-card` of `/destinations` and the home page)
    and `home-destinations.css`. Tokens only, no hex.
  - Text on photos: the overlays are dark under the copy only
    (`--copy-edge`, and `--photo-top-shade` under the home page's clear header). When
    a light tint can't hold AA, darken the photo under the text, not the
    whole panel. `browser-contrast` measures it (sticky elements pinned).
- **Editorial layouts** (`src/styles/editorial.css`, `docs/reviews/generic-ui-audit.md`):
  - Photos lead: full-width bands, split photo and text, an asymmetric grid, plain
    lists with hairlines. No pill eyebrows, no icon squares, no fade-up on scroll.
  - Glass only on the header, map panels and overlays on photos.
  - One icon set at one size: `.site svg.lucide` is 18 px. Icons mark controls and
    contact details, not decoration.
  - `plain-copy` fails on stock phrases, em dashes and reply-time promises in the
    public components.
  - **Stats** (`site_settings.stats`, `shared/site-stats.ts`, `StatStrip`): up to four,
    from Admin → Settings, hidden when empty. Every number needs a source; the
    sources are in the audit. National parks stays out: the sources disagree.
  - `npm run screenshots -- --live-photos <site URL>`: the scratch databases have no
    R2 rows, so without it both versions show the seed's stock photos.
- **Ads:** the Meta Pixel runs only with `META_PIXEL_ID`, a published `/privacy` (in production) and the
  visitor's "Accept" (`src/lib/consent.ts`, `meta-pixel.ts`, `AdTracking.tsx`, its own chunk). Never on `/admin`
  or `/unsubscribe` (`adsAllowedOn`, `shared/ad-tracking.ts`): the CSP there has no Meta host either.
  - An event is a name only: no parameters, no advanced matching. A form says what happened with
    `announceAdEvent` and never calls `fbq` itself. A new event changes `shared/legal/privacy.ts` too.
  - `utm_*` labels (`shared/campaign.ts`, 0035) are saved without the pixel or consent; click IDs never are.
  - Tests always stub Meta's hosts. `ads.test`, `browser-ads`.
- **Dialogs** (enquiry, search, hidden gem, photo story, the phone menu)
  use `useModalFocus`: focus trapped, Escape closes, the page behind inert
  and not scrolling. `html { scrollbar-gutter: stable }` keeps the
  scrollbar's space while scrolling is locked, so nothing shifts (#30).
- **Themes** (redesign PR 5): every colour is a token in
  `src/styles/tokens.css`, with dark values under `:root[data-theme="dark"]`.
  `public/theme-init.js` (a classic script, above the stylesheets) sets the
  theme before the first paint: the saved choice (`site:theme`, from the
  Navbar's toggle), else the site's default mode (below), else light. Browser
  tests that need dark save the choice (`saveTheme`, `server/test/chrome.ts`). The maps stay on a light
  basemap in both themes (#41): CARTO Voyager with `VITE_CARTO_KEY`,
  OpenStreetMap without it (`shared/map-tiles.ts`). `browser-contrast` measures AA on
  every page type in both themes, photos painted white (the worst case);
  `browser-hero-contrast` the photo headers. Text on a gold fill is
  `--on-accent`; `--brand-secondary` is a fill under white text, never text.
- **Default mode** (Admin → Appearance, `site_settings.default_mode`, 0033,
  `shared/default-mode.ts`): what a first-time visitor sees, `light` (default), `dark` or `auto`
  (the device's `prefers-color-scheme`, followed live). Express writes `data-default-mode` on
  `<html>` next to `data-palette` (`injectDefaultMode`); `theme-init.js` reads it only when
  nothing is saved, so the visitor's choice always wins (`resolveTheme` is the same rule for the
  app). Nothing in a request or the browser sets it (`default-mode.test`, `browser-appearance`).
- **Admin → Appearance** (`src/admin/components/AppearancePanel.tsx`, handoff Task 7): the
  default mode and the colour theme in one panel, from the admin top bar's palette button (a
  popover; a bottom sheet under 700 px) and inline in Admin → Settings. A choice previews on
  the admin's tab at once (`src/admin/appearance.ts`, one preview shared by both copies) and
  is saved only by "Save for all visitors" (the settings API with its 409 check); Cancel,
  closing or leaving the page puts the tab back. Each group is a radiogroup with a roving
  tabindex. The settings form keeps both values but renders neither, and its reload keeps
  what's being typed (`keepDirtyValues`). `browser-appearance` covers it, AA in all six sets.
- **Colour themes** (`docs/plans/brand-themes.md`, PR B, `shared/palette.ts`): Sunset (the
  default, from the logo), Emerald (the colours before, every token identical) and Ocean, each
  light and dark: six sets.
  - Only an admin chooses (Admin → Appearance, `site_settings.palette`, 0032).
    Express writes `data-palette` on `<html>` next to `data-text-size` (`injectPalette`) in every
    page, public and admin: no script, no flash. No attribute means Sunset. Nothing in a request
    or the browser (query, cookie, header, storage) is read for it (`palette.test`,
    `browser-palette`). A save changes the admin's tab at once, other pages on their next load.
  - `tokens.css`: each theme sets only its swatches (`--palette-*`, role names after Emerald's
    colours) and channels, on `:root, [data-palette="sunset"]`, `[data-palette="emerald"]`,
    `[data-palette="ocean"]`. The semantic tokens are declared once for light and once for dark
    on `:root, [data-palette]`, so they're worked out again wherever a theme applies: the
    Appearance panel's thumbnails and swatches are `[data-palette][data-theme]` boxes rendered
    with the real tokens.
  - **Nothing outside `tokens.css` names a swatch** (`colour-tokens`): use a semantic token,
    adding one there if needed (`--cool-tint`, `--gold-text`, `--skip-link-*`,
    `--focus-*-on-fill`, `--scrim` came from this). Photo overlays stay neutral in every theme.
  - The manifest's `theme_color` and `background_color` follow the theme (`PALETTE_THEME_COLOR`).
  - `browser-contrast.test` (Sunset), `browser-contrast-emerald` and `browser-contrast-ocean`
    share `contrast-suite.ts`: every page type, light and dark, 375 and 1280 px.
    `browser-hero-contrast` and `browser-glass`'s blur check run in every theme too (the blur
    check's calibration is Emerald's, where it was set).
  - `npm run screenshots -- --palette <name>` sets the "after" site's theme and names its shots
    after it; `--appearance` takes the Appearance panel, its phone sheet, Settings and two
    first visits (default Dark, Auto on a dark device).
- **Error boundaries:** each public section is wrapped in `Section`
  (`src/pages/Section.tsx`, renders nothing on error), and each page in a
  boundary in `PublicLayout.tsx`; admin pages fall back to `PageCrash`.
- **Enquiries:**
  - The public insert's column list is `INQUIRY_INSERT_COLUMNS`
    (`shared/inquiry-schema.ts`); never read `status`, `admin_notes`, `spam`
    or `closed_at` from a request.
  - The honeypot in `InquiryModal` must stay its form's first child (Tailwind
    v4's `space-y-*` puts a margin on every child but the last).
  - `server/test/browser-inquiry.test.ts` compares its render against
    `ca26709` (typography).
- **Wishlist** (`shared/wishlist.ts`, `src/lib/wishlist.ts`, `SaveButton`, `/wishlist`):
  - Kept only in the visitor's browser (localStorage, `site:wishlist`, at most 30): no
    account, nothing on the server, no tracking. Only ids are stored. It reaches us
    only if they send the enquiry, through the same form, validation and honeypot.
  - `useWishlist().items` leaves out what the site no longer publishes, quietly. Those
    stay stored until their space is needed, so a republished row comes back.
  - Where storage is blocked, `available` is false: the buttons, icon and links render
    nothing, and `/wishlist` explains itself. So `browser-home-baseline`, which renders
    on a blank page with no storage, can't see the buttons: `browser-wishlist`,
    `browser-contrast` and `browser-text-size` cover them.
  - `SaveButton` is a sibling of a card's link, never inside it. It's solid, so it holds
    AA over any photo. What holds it needs `:empty { display: none }`.
  - The header's icon is not a nav link, and the Footer's link is in its bottom row:
    the Footer's Navigation list stays the Navbar's links (`browser-pages`). On phones
    the header holds five controls (a smaller logo up to 430 px); with less room than
    21.4rem the icon goes and the phone menu has the wishlist.
  - The header's badge sits outside the heart, "9+" above 9; the heart fills from 1. Its
    12 px number is the one thing under the 13 px label floor, by design, in rem like the rest.
  - `/wishlist` is noindex, with no canonical, and isn't in the sitemap or `llms.txt`.
  - `npm run screenshots -- --saved-wishlist` opens every page with a saved list.
- **When to go** (`shared/best-months.ts`, `src/pages/WhenToGoPage.tsx`, `SeasonMap`):
  - `destinations.best_months` (0022) is months 1 to 12, sorted; `best_time` stays the text pages show. Filled from
    `best_time` only where the whole text is clear: strict on purpose, so "Late November – April" stays empty for an admin.
  - Great: a best month. OK: next to one (across the new year too). Not ideal: neither. Not set: no months, which stays out
    of the "best places" lists. Every state has its own icon, fill and ring, and words in the legend and popup: never colour alone.
  - The slider is a native range input with `aria-valuetext`, opening on this month in `Asia/Colombo`. A new month changes
    each marker's insides, never the marker, so focus and the view stay.
  - `SeasonMap` shares Leaflet, the tiles and `SRI_LANKA_BOUNDS` with `InteractiveMapSection`, but none of its filters or panels.
    The floating buttons already avoid it: `.leaflet-control` is in `AVOID`.
  - The explainer is `site_settings.when_to_go_explainer`, paragraphs separated by a blank line; empty hides it. Its default names
    no rainfall figures. A change to it should stay within `docs/reviews/when-to-go-sources.md`, or add to it.
  - `resetContent()` replays 0022 after 0002 and 0007, because 0002 knows nothing of the column. The fixtures' `bestMonths` must
    match what 0022 reads from their `bestTime` (`when-to-go.test`).
  - `npm run screenshots -- --when-to-go --live-photos <site URL>` takes this feature's ten pairs.
- **Nearby attractions** (0023, `shared/geo.ts`, `AttractionCard`, `src/styles/attractions.css`):
  - Each belongs to one destination (deleting it deletes them; the admin says how many first). Public only
    while it and its destination are published: `GET /api/content` joins them. New rows are drafts.
  - On a destination's page, "Nearby attractions" (the other destinations below are "Similar places"): cards that aren't links (an attraction has no page), with a Save
    button, a placeholder without a photo, and "About N km away", a straight line (`distanceLabel`); the page
    says the road is longer. Search results and map popups link to the card, `#attraction-<id>`.
  - On the maps, small diamonds (never a disc, so never taken for a destination): on `/explore` from zoom 10,
    or a picked place's from 9 (`?place=<id>`, "View on map"); on `/when-to-go` from zoom 10, or a place's own
    while its popup is open. The island view has none. They step aside for destination markers
    (`spreadByRank`), and their names show on hover and focus only.
  - The admin: a list by destination (`?destination_id=`, kept after a save), a map under the coordinates (a
    click or a drag sets them; its height is on a wrapper, since `.leaflet-container`'s rules beat Tailwind's),
    and reordering that swaps two rows within the filter.
  - `npm run content:import` (`server/src/content-import.ts`) writes `scripts/content/places.json` as drafts.
    It updates only rows it created and nobody has saved since (`content_imports`), leaves the seed's and the
    admin's alone, and never re-creates a deleted one. Photos go to R2 with their Commons credit, once. Every
    fact and photo: `docs/reviews/places-sources.md`; a change to the file should stay within it.
  - The tests' content has Galle's four attractions, published, without photos (`resetContent`).
  - `npm run screenshots -- --attractions --live-photos <site URL>` takes this feature's ten pairs.
- **Newsletter** (`server/src/routes/newsletter.ts`): the Footer form stores
  addresses; nothing sends them yet. Unsubscribing is a POST from the
  `/unsubscribe?token=` page (never a GET) and deletes the row. Its honeypot
  must stay the form's first child, as in `InquiryModal`.
- **Database TLS** (`shared/pg-connection.ts`): libpq's `sslmode` meanings.
  `require` encrypts without verifying, for Railway's public proxy; the
  deployed app uses the internal URL with no `sslmode`.
- **Site settings links** are NULL or `https://…` (migration 0004). An unset
  link, or a placeholder (`realLink`, `shared/business.ts`: a site's bare home page
  such as `https://www.instagram.com/`), isn't rendered at all: the footer never has
  an `<a>` without an `href` (`browser-seo`).
- **Tests:** `npm test` runs `scripts/run-tests.mjs`: each file in its own
  process, 60 s per test, and every hook passes `HOOK_TIMEOUT`.
- **Tour routes** live in `tour_stops` (0007 replaced `tours.route`). A
  destination on a route can't be deleted (409). `resetContent()` re-adds
  `tours.route` and replays 0002 then 0007; keep 0007 re-runnable. Each
  reset adds and drops a column, and dropped columns count towards
  Postgres's 1600-column limit, so a long-used local test database
  eventually fails with "tables can have at most 1600 columns": recreate it.
  `scripts/route-stops.ts` mirrors its conversion for `verify:roundtrip`.

- **Bookings** (`server/src/routes/bookings.ts`, `shared/booking.ts`,
  `docs/BOOKING_*.md`): requests, not reservations; behind
  `BOOKINGS_ENABLED`. Off, every booking route is a JSON 404, `/booking` a
  404 page, and nothing links there (`navLinks(features)`, `useFeatures()`
  from `/api/content`). Migration 0014 runs either way. The guest cookie is
  `__Host-`, the database keeps its SHA-256 only; never log a request. GPS
  only on the button press; no geocoding service. The ride form at `/booking`
  sends nothing to the server (#45, `docs/RIDE_WHATSAPP.md`): submitting opens
  a WhatsApp draft to `site_settings.whatsapp_number`, for the visitor to
  review and send. `/booking?tour=…`, the API and the admin's records stay.

- **Vehicle categories** (0027, `shared/booking.ts`, `docs/plans/ride-vehicle-picker.md`):
  - Passenger counts never include the driver: every ride comes with one. The page says "Driver
    included" once and words capacity as passengers, never seats.
  - `min_passengers` to `passenger_capacity` is the range; `checkCapacity`, the cards, the summary
    and the WhatsApp line all read it (`passengerRange`, `smallestFit`, `maxPassengers`). No seat
    numbers in components.
  - The ride page offers only categories taking requests, in `sort_order`. Mini, Car, SUV, AC Bus and
    Bus are on (0028); Mini Van and Van are seeded off until the owner confirms them.
  - Luggage is one number for the vehicle (`luggage_capacity`) or per passenger
    (`luggage_per_passenger`, the buses' 2), never both: `bagsLabel`, `groupBags`. `air_conditioned`
    puts an AC badge on the card.
  - Each category shows its icon (`VehicleIcon`: eight inline sketch-style SVGs, outlines in the
    `--vehicle-ink` filled with the card's own colour, `--vehicle-paper`, so a selected card recolours
    them), unless Admin → Bookings sets an image from the media library, which replaces it. Never a
    committed image. The wobble is one SVG filter per page (`VehicleSketchFilter`), from 640 px up.
  - **Goods** (0029, plan part 12): `kind` is `passenger` or `goods`. A goods category (the Mini
    Lorry, 100 kg) has `max_load_kg` and no luggage, and its `passenger_capacity` is its seats next
    to the driver; nobody rides in the back. It appears only on the ride page's Goods tab (shown
    while one takes requests), never in the passenger picker or the tour selector, and
    `checkCapacity` refuses it for a passenger request. Goods go through WhatsApp only
    (`goodsSchema`, `checkLoad`, `checkRiders`, `goodsWhatsAppUrl`). The weight is optional.
  - The floating Book a ride steps out while the hero's own Book a ride is on screen
    (`FloatingActions`); `browser-floating-visible` expects it.
  - The hero's "Book a ride" slide (second) and button exist only with bookings on
    (`shared/ride-slide.ts`, which also holds the slide's image); `browser-hero-booking`.

- **WhatsApp button** (`src/components/WhatsAppButton.tsx`,
  `shared/whatsapp.ts`):
  - Hidden while `site_settings.whatsapp_number` is NULL. A plain `wa.me`
    link: no widget, no script, no CSP change.
  - Its message links to the page the visitor is on (a tour, destination or
    experience), set by the page with `usePageSubject`.
  - `FloatingActions` stacks it with the Book a ride button, always on screen; they hide
    only while a modal dialog is open (the enquiry form, search, the phone menu).
  - **They hold still while the page scrolls.** Cards, links and buttons pass underneath
    (dodging every row looked broken, #54). 150 ms after the scroll stops they look once, and
    move in one 280 ms ease-out (`--te-float-lift`, no animation with reduced motion), only for
    `AVOID`: the hero's slide controls, the map's controls and Quick Jump, `/explore`'s search
    form (`data-float-avoid`: under them at the top on phones; with it on the page, the h1 too,
    so they never rise onto the headline), scroll-to-top, the
    footer's last row. Rising takes 16 px extra and coming down needs that room, so a boundary
    can't flip them. Don't add anything that scrolls away to `AVOID`. The footer's padding
    keeps the end of each page clear. `browser-floating-visible` counts the moves.
  - Labels: always from 768 px; on phones for 5 s after load, and again on stopping within
    240 px of the top. The icons are 56 px. The pulse is CSS only, off with reduced motion.
  - **The local number is fake:** `94771236478` (`scripts/fixtures/dev-whatsapp.ts`), set by
    `npm run seed:dev`, `resetContent()` and the screenshots' scratch databases. Never in a
    migration or shipped code (`dev-whatsapp.test`). Tests only check the link, never open it;
    `resetContent({ whatsappNumber: null })` is the no-number case.
- **Old links:** `/?tour=<id>` and `/?destination=<id>` must keep reaching
  the pages; they are in WhatsApp chats. `HomeRoute` (`src/App.tsx`)
  redirects them in the browser; phase 8b adds the server's 301. Keep both.
  It also sends the home page's old sections (`/#planner`, `/#journal`…)
  to their pages (`LEGACY_HOME_SECTIONS`, `shared/site-paths.ts`).
- **Tours on phones** (`ToursSection`, `docs/plans/tours-swipe-row.md`): below 768 px the list is a
  scroll-snap row, a card `min(85vw, 26rem)`, with a counter, pointer-only dots (`aria-hidden`,
  `tabindex="-1"`) and Previous/Next shown on keyboard focus. Its controls keep out of the floating
  stack's column (`--tour-float-clear`) rather than joining `AVOID`. 768 px and up is unchanged, and
  `browser-home-baseline` holds ToursSection's 1280 px to `d233e32` (`phoneBaseline` moves only 390 px).
- **Tour categories** (0030, `docs/plans/tour-categories.md`, `TourCategoryRow`, `TourCategoryPage`, `TailorMadeCard`):
  - `tour_categories` (8 seeded, published) and `tour_category_links` (a tour in several, in order; the first is
    its card's label). `tours.category` stays in the database and the admin, shown nowhere.
  - `/tours/category/<id>`: 200 with its own head, a BreadcrumbList and an ItemList (names and links only: no
    prices, no ratings); 404 when unknown or unpublished; `/tours/category` 301s to `/tours`. No tour may have
    the id `category`. In the sitemap and `llms.txt`.
  - Tours is a header group: All tours, then the published categories, from `/api/content`
    (`navItems(features, categories)`). The Footer's list follows. `activeNavigationTarget` takes the longest match.
  - A missing or 0 price reads "Price on request" (`shared/tour-price.ts`), never blank or $0.
  - The tailor-made card ends every tour list, after it (the swipe row counts tours only): the enquiry form with
    "Tailor-made trip", and a WhatsApp link while a number is set.
  - On phones the category row stops short of the floating buttons' column, like the tour cards' buttons;
    nothing new in `AVOID` (`browser-tour-categories`).
  - Seed photos: a category on its seed photo shows the destination's verified one (`PHOTO_CORRECTIONS.tour_categories`).
  - Tour drafts (0031, `docs/plans/new-tours.md`): `scripts/content/tours.json` (11, unpublished, no price,
    `best_months` set) goes in through `npm run content:import` after `places.json` (`server/src/tours-import.ts`),
    with the places' rules: never over an admin's edit, never re-creating a deleted tour. Sources and seasons:
    `docs/reviews/new-tours-sources.md`. The hill train runs only from Nanu Oya since Cyclone Ditwah (20 Jun 2026).
- **Pages and links** (phase 8):
  - Routes are in `src/App.tsx`; every public URL is built with `paths`
    (`shared/site-paths.ts`), and every link is a real `<a href>` (`Link`,
    or `SiteLink` for the nav, which scrolls instead when the target is on
    the current page).
  - The header is `NAV_ITEMS` in the same file, at most six top items, and the logo is the
    way home. Discover now holds Explore map, Destinations, Experiences and When to go. A group is `NavDropdown`: a button that opens real links (the disclosure
    pattern, not `role="menu"`; `browser-header-nav`). New guides go inside Discover. On
    phones each group is a section of the menu, and the Footer's list is all of them, flat.
  - `BrowserRouter`, not the data router: that one adds about 20 KB
    (gzipped) to every page, for scroll restoration we do in
    `src/lib/ScrollRestorer.tsx`.
  - Each page is a lazy chunk. Map code is only in the Explore and tour
    pages' chunks, and Leaflet (JS and its self-hosted stylesheet) loads through
    `loadLeaflet()` (`src/lib/leaflet.ts`) when a map is about to render.
  - The Explore map frames the whole island first, and each filter's
    markers after, padded clear of every overlay (measured: the Map Guide,
    Quick Jump, the zoom buttons, the credit); a resize refits until the
    visitor moves the map. Markers that would overlap are nudged apart at
    each zoom. `browser-map-framing` checks it at three sizes, both themes.
    `npm run bundle:report` prints what each page type loads.
  - Navigations run in a transition: the URL changes a moment before the
    page. `<body data-route>` names the page actually on screen; tests wait
    on it.
  - `server/test/browser-home-baseline.test.ts` compares the home page's
    changed sections against each one's baseline commit (`SECTIONS`),
    pixel for pixel.
- **Head tags and statuses** (phase 8b, `server/src/pages/`):
  - Every page is the `index.html` shell, but Express gives each its own
    status (404 for unknown paths and unpublished slugs) and `<head>`
    (title, description, canonical, Open Graph, Twitter), between the
    `<!--page-meta-->` markers. A new page type needs its path added there.
  - Every injected value goes through `escapeHtml` (`shared/html.ts`).
  - **One host** (`server/src/canonical-host.ts`): with `PUBLIC_SITE_URL` set, a GET or
    HEAD for a page on any other host (www, `*.up.railway.app`) is a 301 to the same path
    and query there. Never `/api/*`: Railway's healthcheck calls `/api/health` on its own
    host. The `Host` header decides (never `X-Forwarded-Host`), compared without case,
    port or trailing dot, so the canonical host never loops. Off without `PUBLIC_SITE_URL`,
    and `createApp`'s `canonicalOrigin` is separate from `site`, so tests that give `site`
    a URL still fetch from 127.0.0.1 (`canonical-host.test`).
  - Every public page preloads `/api/content`, and those in `HERO_IS_SHARE_IMAGE`
    (`pages.ts`) their header photo, with the header's own `srcset` and `sizes`. A page
    whose header stops showing its share image comes out of that set (`browser-preload`).
    The shell and `/api/content` go out compressed (`server/src/compress.ts`).
  - `.site main` is `display: flow-root`: without it a page header's top margin
    collapsed into `<body>`, which jumped 80 px as each page arrived (CLS 0.1).
  - Titles come from `shared/page-meta.ts`, and the brand from
    `shared/brand.ts`, for the client too. A title is the search phrase
    (`PAGE_TITLES`) or the content's own name (`contentTitle`: "Ella, Sri Lanka",
    "<tour>: Sri Lanka Itinerary" when it fits), then the brand, in at most 60
    characters. Meta descriptions are `META_DESCRIPTIONS` (the header subtitles stay
    `PAGE_DESCRIPTIONS`); a row's short one gains a sentence of what its page shows
    (`fillDescription`). The SEO audit's quick wins: `docs/reviews/seo-audit-2026-11.md`.
  - JSON-LD: `TravelAgency` on every page, each contact detail and profile only when
    Admin → Settings really has it (`shared/business.ts` drops empty and placeholder
    values; never ratings, reviews, prices or hours); a `BreadcrumbList` on every indexed
    page below home, named as the page's breadcrumbs (`CRUMB_NAMES`); an `ItemList` on
    the list pages. `og:image:alt` is the photo's own alt (`photoAlt`). Every sitemap URL
    has a `<lastmod>`: a row's `updated_at`, or the day the server started for the fixed
    pages. `seo.test`, `browser-seo`.
  - A tour is also a `TouristTrip` (its published destinations as the itinerary; `touristType`
    only where a category names travellers, `TOURIST_TYPES`; `provider` → the agency's `@id`), and
    a destination a `TouristDestination` (its pin, its published attractions as
    `TouristAttraction`s inside it by `@id`): `PageEntity`, `entityJsonLd` (`head.ts`). Never
    ratings, reviews, prices, offers, hours or dates. `links-schema.test`.
  - Internal links (`browser-links`): a tour links each stop whose destination is published and
    its published categories; a category lists "Places on these tours" (at most six); a
    destination "Tours that visit <name>" (at most four) and When to go. Only published targets.
  - **Legal pages** (`/privacy`, `/terms`; `shared/legal/`, `server/src/legal.ts`): the text is in
    the repo and changes by PR. While it has a `{ confirm: … }` question (or `CLIENT TO CONFIRM`
    typed anywhere) it's a draft: in production the page and `GET /api/legal/:page` are 404s, with
    no footer link; elsewhere it's readable and `noindex`. Only the server imports the texts, so a
    draft is never in the public JavaScript. A URL in Admin → Settings wins in the footer. **A change
    to what's collected, stored, deleted or sent elsewhere changes `privacy.ts` in the same PR.**
    `legal.test`, `browser-legal`.
    **The company has no tourism licence yet:** nothing may say or suggest it has (`licence-claims`).
  - **The first screen is server-rendered** (`docs/plans/server-rendered-headers.md`; home only in
    PR 1): Express puts the Navbar and the page's header inside `#root[data-ssr]`, rendered by the
    app's own components (`src/ssr/first-screen.tsx`, built into `dist/.ssr/`, never served) from
    the same payload as `/api/content` (`loadContentPayload`, `toSiteContent`). `main.tsx` waits
    for the content and the page's chunk (`lazyPage`), then React's first render replaces it with
    identical markup: never hydration. Anything in `SiteFrame`, the `Navbar` or a header must not
    touch `window`, `document` or storage while rendering, and per-visitor state needs a server
    snapshot (the wishlist: nothing saved; the theme toggle: both icons, CSS picks one). A failure
    sends the empty shell. `Server-Timing` on every page. `ssr.test`, `browser-ssr-no-js`,
    `browser-ssr-handover` (identical pixels before and after; painted with its fonts, no later LCP or shift from React).
  - `GET /llms.txt` (llmstxt.org) is Markdown built per request from the
    published rows and `paths`, like the sitemap, and only when
    `SITE_INDEXABLE` is true. Row text goes through `markdownText`.

### Where things live

- Seed content: `scripts/fixtures/*.ts`. It feeds `npm run seed:generate` and
  `npm run verify:roundtrip`. Nothing under `src/` may import it; the app reads
  everything from `GET /api/content`.

## Backlog

Agreed, not started. Each one gets its own plan first.

- **Rotate the Postgres password (address was public; password exposed earlier).**
  Sasindu does it in Railway, following `docs/runbooks/rotate-postgres-password.md`
  (launch checklist item 2). Never from here: no Railway CLI, nothing against production.
- **Disable the Postgres TCP proxy when not running --prod scripts; update
  PROD_DATABASE_URL when re-enabled** (launch checklist item 4). A `--prod` script that
  can't connect most likely means the proxy is off, or came back with a new address.
- **TripAdvisor reviews section:** real reviews only. Ratings come back with it,
  and not before: the seeded `rating` columns stay in the database and the admin API,
  and are neither shown nor in `/api/content` (`no-ratings`).
- **Remove `'unsafe-inline'` from `style-src`:** it is there only for the `<style>` the
  admin's toasts (Sonner) inject. The server-rendered first screen also writes each photo's
  focal point as `style="object-position:…"` (`TravelImage`): those need a class, or a CSS
  custom property set by a stylesheet, first (`ssr.test` lists every `style=`).
- **Booking flow fixes:** Sasindu will list them.
- **Mobile performance to 90** (`docs/reviews/audit-2026-11.md`, "Left"): measure
  production first; then server-rendered page headers or a smaller entry, each its own plan.
- **`/booking?tour=…` layout shift** while its catalog loads (the same audit).
- **After the R2 move (done 22 Nov 2026, #63):** a week later, with no errors, unset
  `R2_PREVIOUS_PUBLIC_BASE_URL` in Railway, then a PR removes its support.
- **The media library's "in use" check doesn't see vehicle images** (#65): `usageOf`
  walks `IMAGE_COLUMNS` only, so deleting a photo a vehicle category uses
  (`booking_vehicles.image_url`) gives no warning. `OTHER_IMAGE_COLUMNS`
  (`maintenance.ts`) already lists the column.
- **The enquiry form moves 1 px after it opens:** the panel sits at a fractional
  position, and Chrome repaints some rows 1 px apart after the entrance (`browser-inquiry`'s
  `screenshot()`). Tiny; whole-pixel centring would end it.
- **Admin drawer focus trap:** the phone drawer in
  `src/admin/components/AdminLayout.tsx` doesn't use `useModalFocus` yet.
- **The parked WhatsApp flaky test:** `browser-whatsapp`'s phone check ("steps
  aside from the zoom buttons"); the cause is unknown. Its diagnostic is in the
  test (#21, `explainOnFailure`) and prints when the check fails.
- **Replace the Belilena image** in the admin (Sasindu).
- **The CSP allows `https://tile.openstreetmap.org`:** it's the maps' fallback when
  `VITE_CARTO_KEY` isn't set (`shared/map-tiles.ts`). OpenStreetMap's tile servers don't allow
  heavy commercial use: check the production build has the CARTO key, then remove the OSM
  fallback and its CSP entry, or keep it only for local runs.
- **HSTS is `max-age=86400`:** raise it to a year (`max-age=31536000`, without `preload`)
  once the domain has been stable for a few weeks.

## Standing rules

### Team and merging

- **Sasindu is the project lead and design approver.** He reviews and merges
  his own PRs after CI is green. Other contributors' PRs (for example
  Roshika's) need Sasindu's approval before merging.
- **Never merge on red CI. Always merge with "Create a merge commit":** the
  pixel baselines are commits, so a squash or a rebase breaks them.
- **One redesign PR open at a time; small fix PRs may be open alongside.**
- **Plan first, then stop.** Write the plan and wait for approval before
  writing any code.
- **Push and open PRs without stopping once all local checks pass. Never merge
  a PR yourself.**
- **`main` takes changes through pull requests,** and a ruleset on `main` enforces it:
  a PR is required (0 approvals, because Sasindu merges his own), the `checks` status
  must pass, and force pushes and deleting the branch are blocked. Nobody can bypass
  it. Push a branch, open a PR, and wait for CI (`.github/workflows/ci.yml`, job
  `checks`). Merging deploys: Railway builds from `main` and *Wait for CI* holds it
  until CI passes.

### Design changes

- **Public design changes need evidence and Sasindu's approval.** Any change
  to markup, `className`, styles or layout of the public site (or the
  admin):
  - is called out in its plan first;
  - comes with before/after screenshots of every page it touches, at
    1280 px and 375 px, in light and dark once the dark theme exists
    (`npm run screenshots -- --base origin/main`, saved in
    `docs/screenshots/<branch>/`, which is git-ignored: screenshots are
    never committed). The PR description lists the pages that changed
    (from `summary.md`) and the author drags those before/after pairs into
    the PR on GitHub. A PR with no visual change says so, with the count of
    identical pairs, and no images;
  - is approved by Sasindu before merging.

  A pixel test (`browser-home-baseline`, `browser-inquiry`) is re-baselined
  only for sections the PR changes on purpose, in that PR, and listed in
  its description. Tests are never deleted or weakened to get a change
  through. The redesign's order and rules: `docs/plans/redesign-redo.md`.

### CI

- **Re-running CI** is allowed only for the known WhatsApp zoom-button flake,
  or for infrastructure failures where the code never ran (Docker pull limits,
  GitHub billing). Investigate everything else. That includes `browser-inquiry`: its
  "the baseline differs from itself" was a timing race in how Chrome paints the
  panel, fixed in the wishlist PR (the test's `screenshot()` explains it). If it fails
  again, find the cause; don't re-run it.

### Running tests on this laptop

- **One file at a time, in the foreground.** No background test runs or
  watchers.
- **If available memory drops below 2 GB, stop and tell Sasindu** instead of
  restarting.
- **Close each browser tab after its screenshot,** and clean up leftover test
  processes.

### Databases and secrets

- **Local runs never use production.** `DATABASE_URL` is the local Postgres
  (`localhost:5433`, a `*_dev` database); tests use `TEST_DATABASE_URL`
  (a `*_test` database). The server and `migrate` refuse any other host unless
  `NODE_ENV=production` (`shared/database-target.ts`).
- **Production only through `PROD_DATABASE_URL` with `--prod`,** after the host
  is typed back (`admin:create`, `images:audit`, `brand:audit`, `images:import`,
  `content:import`, `media:rebase`). Never run anything against production without asking.
- **Never read, print or copy `.env`'s contents,** and never copy `.env` into a
  worktree.
- **`npm run db:backup -- --prod` is read-only** (the same typed host check) and
  writes `backups/`, which is git-ignored: dumps hold password hashes and
  enquiries, and `no-committed-backups` fails if one is ever tracked. It never
  prints the URL or password (libpq's variables, redacted output), and refuses
  if the local pg_dump is older than the server.
- **Never run the Railway CLI.** It is linked at the home directory to a
  different project (`alluring-warmth`), not this one.
- **`db/migrations/0002_seed.sql` is an upsert.** Never run it by hand against
  production. It overwrites admin edits.
- **Never edit a migration that has been applied; write a new one.** Not even a
  comment. `migrate` records only file names in `schema_migrations`, so an edit
  never reaches production and fresh databases quietly differ from it. A change
  to data goes in a new migration that touches a row only while it still holds
  the exact old value (0021, 0025, 0026), so admin edits stay.
  `migrations-frozen` fails if a listed file changes, and every migration's hash
  goes in `server/test/applied-migrations.ts` in the PR that adds it. That
  includes 0002: `npm run seed:generate` would rewrite it, so a fixture change
  needs a new migration too. `brand-strings` skips the frozen files: the earlier
  name stays in them.
- **Rotate the Postgres password before go-live.** It is on the launch
  checklist (`docs/LAUNCH-CHECKLIST.md`, item 2), with everything else before launch;
  the steps are `docs/runbooks/rotate-postgres-password.md`.

### Security and design

- **The CSP stays strict:** self-hosted fonts and assets only, no
  `'unsafe-inline'`, no new external hosts without asking. `script-src` must never
  have `'unsafe-inline'`. Already allowed, and not to grow: `style-src` has
  `'unsafe-inline'` only for the `<style>` the admin's toasts (Sonner) inject (its
  removal is in the backlog); `img-src` has Unsplash, R2 and the map tile hosts.
- **New photos go through Admin → Media (R2), never into the repo.**
  `no-committed-images` fails on any jpg, png, webp or avif under `public/`, except
  the exact logo files in `public/brand/` (`shared/brand-files.ts`).
- **Screenshots are never committed** (`docs/screenshots/` is git-ignored, and
  `no-committed-images` fails if anything there is tracked).
- **AA contrast in every colour theme, light and dark. One `h1` per page.**
- **Self-hosted fonts only: DM Sans for text, Playfair Display for headings, Allura for
  accent words. Body text at least 16 px on phones. The admin's text size options are 100,
  110 and 120%.**
- **The brand is in `shared/brand.ts`.** Everything the site says about itself
  comes from there, with Admin → Settings on top (brand name, short name,
  tagline, legal name, home headline). Never write the name, tagline or legal
  name anywhere else: read `BRAND`, `useBrand()` or `loadBrand()`.
  `brand-strings` fails on any earlier name or the old placeholder in any tracked
  file outside `docs/`. Contact details come only from Admin → Settings; seeds
  hold obviously fake ones. Emails take only their sender *name* from the brand:
  the address stays NOTIFY_EMAIL_FROM's.
- **`BOOKINGS_ENABLED` must be off in production** until there's a privacy policy
  and real vehicle capacities. This is the rule, not a report of what's set: the audit
  of 23 Nov 2026 found it **on**, and `/booking` still answered 200 on 27 Dec. Check
  `features.bookings` in the site's `/api/content` before saying which it is.
- **Never log request data.** `errorHandler` logs errors through
  `describeForLog` (no Postgres `detail`, no request bodies). Enquiry names,
  emails and messages must never reach the logs.

### Deployment and ports

- **Railway API service variables:**
  - `DATABASE_URL = ${{Postgres.DATABASE_URL}}`
  - `NODE_ENV=production`
  - `NPM_CONFIG_PRODUCTION=false`. Without it, `npm ci` skips vite and
    typescript and the build fails.
  - Do not set `PORT`. Railway injects it.
  - `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`,
    `R2_PUBLIC_BASE_URL`: image uploads. All five or none; missing ones turn
    uploads off without stopping the site.
  - `R2_PREVIOUS_PUBLIC_BASE_URL`: only while R2 moves
    (`docs/runbooks/move-r2-to-client.md`): the old base, still allowed for images.
  - `RESEND_API_KEY`, `NOTIFY_EMAIL_TO` (and optionally `NOTIFY_EMAIL_FROM`):
    new-enquiry emails. Off without the first two.
  - `PUBLIC_SITE_URL`: the public `https://` origin. Every absolute URL the
    server writes comes from it (canonical, `og:url`, share images, the
    sitemap, `llms.txt`, the email's link). Unset: each request's own host.
  - `SITE_INDEXABLE`: `true` opens the site to search engines. Unset or
    anything else keeps them out (robots.txt `Disallow: /`, `noindex` on
    every page, no sitemap, no `llms.txt`). Launch checklist item 21.
  - `META_PIXEL_ID`: the Meta Pixel's ID (digits). Unset or invalid: no pixel, no banner. Launch checklist item 25.
  - `BOOKINGS_ENABLED`: `true` turns booking requests on. Unset or anything
    else keeps them off (the page and API are 404s). Launch checklist item 24.
- **The local API runs on port 8081**, because Apache holds 8080. Vite proxies
  `/api` there.

## Checks

CI runs all of these on every pull request and every push to `main`, except
when only Markdown changed (top-level `*.md`, or `docs/` outside
`docs/screenshots/`): then the `checks` job runs and passes without them, so the
required status still reports. Don't replace that with a workflow `paths-ignore`:
a required check that never reports blocks the merge. A newer push to a pull
request cancels its older run; runs on `main` are never cancelled.

- `npm run typecheck`
- `npm run build`
- `npm test` (the browser tests need the build first)
- `npm run verify:roundtrip` must pass. It proves the rows the database stores
  map back to exactly the values the approved components render.
- The pixel tests (`browser-home-baseline`, `browser-inquiry`) pass against
  their baseline commits; a PR that changes a section's design moves that
  section's baseline, with screenshots and Sasindu's approval.
