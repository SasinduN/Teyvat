/**
 * Which legal pages (`/privacy`, `/terms`) the site has.
 *
 * A page is published only when its text has no `[CLIENT TO CONFIRM]` left. Until then it's a
 * draft: in production it doesn't exist (the page and its API are 404s, no footer link, not
 * in the sitemap or llms.txt), and elsewhere it can be read at its address, marked as a draft
 * and `noindex`, so it can be reviewed. The rest of the site treats it the same either way.
 */
import { BRAND } from '../../shared/brand';
import { isComplete, LEGAL_PAGES, type LegalPageId, type LegalText } from '../../shared/legal/document';
import { privacyText } from '../../shared/legal/privacy';
import { termsText } from '../../shared/legal/terms';
import { isProduction } from './env';

export type LegalState = 'published' | 'draft' | 'hidden';

export interface LegalSite {
  text: Record<LegalPageId, LegalText>;
  state: Record<LegalPageId, LegalState>;
}

/** Defaults to the real texts, and drafts readable only outside production; tests pass their own. */
export function legalSite(options: { text?: Partial<Record<LegalPageId, LegalText>>; showDrafts?: boolean } = {}): LegalSite {
  const text = { privacy: privacyText, terms: termsText, ...options.text };
  const showDrafts = options.showDrafts ?? !isProduction;
  const stateOf = (page: LegalPageId): LegalState => (isComplete(text[page](BRAND)) ? 'published' : showDrafts ? 'draft' : 'hidden');
  return { text, state: { privacy: stateOf('privacy'), terms: stateOf('terms') } };
}

export const publishedLegalPages = (legal: LegalSite): LegalPageId[] => LEGAL_PAGES.filter((page) => legal.state[page] === 'published');
