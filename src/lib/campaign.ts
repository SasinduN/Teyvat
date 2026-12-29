import { CAMPAIGN_FIELDS, cleanCampaign, type Campaign } from '@shared/campaign';

/**
 * The visit's campaign labels (`shared/campaign.ts`), kept in this tab until it closes: the
 * first ones the visit arrives with, so a later link inside the site doesn't replace them.
 */
const KEY = 'site:utm:v1';
let memory: Campaign | null = null;

/** Once, before the router can redirect the landing address away (`main.tsx`). */
export function captureCampaign(): void {
  if (/^\/admin(\/|$)/i.test(window.location.pathname) || hasAny(visitCampaign())) return;
  const params = new URLSearchParams(window.location.search);
  const found = cleanCampaign(Object.fromEntries(CAMPAIGN_FIELDS.map((f) => [f, params.get(f)])));
  if (!hasAny(found)) return;
  memory = found;
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify(found));
  } catch {
    // Storage blocked: kept until the page is reloaded.
  }
}

export function visitCampaign(): Campaign {
  if (memory) return memory;
  try {
    return cleanCampaign(JSON.parse(window.sessionStorage.getItem(KEY) ?? 'null'));
  } catch {
    return cleanCampaign(null);
  }
}

const hasAny = (campaign: Campaign) => CAMPAIGN_FIELDS.some((f) => campaign[f]);
