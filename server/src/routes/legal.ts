/** `GET /api/legal/:page`: a legal page's text (`privacy`, `terms`). A 404 while it's hidden (`../legal.ts`). */
import { Router } from 'express';

import { LEGAL_PAGES, type LegalPagePayload } from '../../../shared/legal/document';
import { loadBrand } from '../brand';
import { ApiError, asyncRoute } from '../http';
import type { LegalSite } from '../legal';

export const legalRouter = Router();

legalRouter.get(
  '/legal/:page',
  asyncRoute(async (req, res) => {
    const legal = req.app.locals.legal as LegalSite;
    const page = LEGAL_PAGES.find((id) => id === req.params.page);
    if (!page || legal.state[page] === 'hidden') throw new ApiError('not_found', 'No such page.');
    const payload: LegalPagePayload = { ...legal.text[page](await loadBrand()), draft: legal.state[page] === 'draft' };
    res.set('Cache-Control', 'no-cache').json(payload);
  })
);
