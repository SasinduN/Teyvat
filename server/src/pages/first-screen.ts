/**
 * The server-rendered first screen (`docs/plans/server-rendered-headers.md`, PR 1): the
 * markup Express puts inside `#root`, so the page's header paints before any JavaScript.
 *
 * The renderer is the app's own components, built by `scripts/build-server.mjs` into
 * `dist/.ssr/first-screen.js` next to the client build (`src/ssr/first-screen.tsx`). It is
 * loaded once, on the first page that needs it. Without a build, or if it fails to load or
 * to render, the page goes out with an empty `#root` as before and the browser renders it:
 * never a broken page.
 */
import { pathToFileURL } from 'node:url';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { SiteContentPayload } from '../../../shared/api';
import { escapeHtml } from '../../../shared/html';
import { describeForLog } from '../http';

type Renderer = (path: string, payload: SiteContentPayload) => string | null;
interface RendererModule {
  renderFirstScreen: Renderer;
  FIRST_SCREEN_PATHS: readonly string[];
}

/** The shell's empty root, as `index.html` has it; the first screen goes inside. */
const EMPTY_ROOT = '<div id="root"></div>';

/** Puts `markup` inside the shell's `#root`, marked `data-ssr` for `src/main.tsx`. */
export function injectFirstScreen(html: string, markup: string): string {
  const at = html.indexOf(EMPTY_ROOT);
  if (at === -1) return html;
  return `${html.slice(0, at)}<div id="root" data-ssr>${markup}</div>${html.slice(at + EMPTY_ROOT.length)}`;
}

/** The accent font as `src/styles/fonts.css` names it: the key of its built file in Vite's manifest. */
const ACCENT_FONT = 'node_modules/@fontsource/allura/files/allura-latin-400-normal.woff2';

/** The accent font's address in the build at `clientDist`, the file the stylesheet asks for; null without one. */
export function accentFont(clientDist: string): string | null {
  try {
    const manifest = JSON.parse(readFileSync(join(clientDist, '.vite', 'manifest.json'), 'utf8')) as Record<string, { file?: string }>;
    const file = manifest[ACCENT_FONT]?.file;
    return file ? `/${file}` : null;
  } catch {
    return null;
  }
}

/**
 * The head's preload of the accent font, when the first screen has accent words. Without it the
 * font lands after the first paint, React's copy of the headline is slightly larger than the
 * server's, and Chrome counts that copy as a new, later LCP (`docs/plans/hydrate-home.md`).
 * `crossorigin` because the stylesheet's own request has it: otherwise the file is fetched twice.
 */
export function accentFontPreload(markup: string, font: string | null): string {
  if (!font || !/<[a-z][^>]*\sclass="(?:[^"]*\s)?te-accent[\s"]/.test(markup)) return '';
  return `\n<link rel="preload" as="font" type="font/woff2" href="${escapeHtml(font)}" crossorigin>`;
}

export interface FirstScreen {
  /** Whether `path` has a server-rendered first screen (and the renderer loaded). */
  covers: (path: string) => Promise<boolean>;
  /** The markup, or null: render failed (logged), or the path has none. */
  render: (path: string, payload: SiteContentPayload) => Promise<string | null>;
}

/** The first screen from the module at `file`, or one that renders nothing when there's no file. */
export function firstScreen(file: string): FirstScreen {
  let loading: Promise<RendererModule | null> | null = null;
  const load = () =>
    (loading ??= existsSync(file)
      ? (import(pathToFileURL(file).href) as Promise<RendererModule>).catch((error: unknown) => {
          console.error(`[pages] couldn't load the first-screen renderer: ${describeForLog(error)}`);
          return null;
        })
      : Promise.resolve(null));

  return {
    covers: async (path) => (await load())?.FIRST_SCREEN_PATHS.includes(path) ?? false,
    render: async (path, payload) => {
      const module = await load();
      if (!module) return null;
      try {
        return module.renderFirstScreen(path, payload);
      } catch (error) {
        console.error(`[pages] couldn't render the first screen of ${path}: ${describeForLog(error)}`);
        return null;
      }
    }
  };
}
