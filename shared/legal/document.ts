/**
 * The legal pages' text (`/privacy`, `/terms`): its shape, and when it may be published.
 *
 * The text is in `privacy.ts` and `terms.ts`, so every change to it is reviewed in a pull
 * request. Only the server imports those two: a page's text reaches the browser through
 * `GET /api/legal/:page`, so an unfinished draft is never in a public JavaScript file
 * (`legal.test`). The client imports only this file's types.
 */
import type { Brand } from '../brand';

export const LEGAL_PAGES = ['privacy', 'terms'] as const;
export type LegalPageId = (typeof LEGAL_PAGES)[number];

/** What stands in the text wherever only the client can say. */
export const CONFIRM_MARKER = '[CLIENT TO CONFIRM]';

/** A paragraph, a list, or a question for the client: while one is left, the page is a draft. */
export type LegalBlock = string | { list: string[] } | { confirm: string };

export interface LegalSection {
  /** The heading's anchor. */
  id: string;
  heading: string;
  blocks: LegalBlock[];
}

export interface LegalDocument {
  /** The day the text last changed (YYYY-MM-DD): shown on the page, and the sitemap's `<lastmod>`. */
  updated: string;
  intro: string;
  sections: LegalSection[];
}

/** The text for a brand: its names come from `shared/brand.ts` and Admin → Settings. */
export type LegalText = (brand: Pick<Brand, 'name' | 'legalName'>) => LegalDocument;

/** `GET /api/legal/:page`. */
export interface LegalPagePayload extends LegalDocument {
  /** Not finished: shown only outside production, with a notice. */
  draft: boolean;
}

/** The questions still open, in order. */
export const openQuestions = (doc: LegalDocument): string[] =>
  doc.sections.flatMap((section) => section.blocks.flatMap((block) => (typeof block === 'object' && 'confirm' in block ? [block.confirm] : [])));

/** Finished: no question left, and no marker typed into the text either. */
export const isComplete = (doc: LegalDocument): boolean => openQuestions(doc).length === 0 && !JSON.stringify(doc).includes('CLIENT TO CONFIRM');
