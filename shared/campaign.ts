/**
 * Which advert or link an enquiry or tour booking request came from: the four `utm_*` labels of
 * the address the visit started on. We choose them in Ads Manager; they name a campaign, not a
 * person. Click IDs (`fbclid`, `gclid`) are never read or stored: those do point at a person.
 *
 * It doesn't depend on the Meta Pixel or on consent to it, and nothing here is sent to Meta.
 */
export const CAMPAIGN_FIELDS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content'] as const;
export type CampaignField = (typeof CAMPAIGN_FIELDS)[number];
export type Campaign = Record<CampaignField, string | null>;

/** Also a CHECK in the database (0035). */
export const CAMPAIGN_MAX_LENGTH = 100;

/** One label as plain text: no control or invisible characters, one line, at most 100 characters. Anything else is null, never an error: a bad label must not cost an enquiry. */
export function cleanCampaignValue(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = value
    .slice(0, 2000)
    .replace(/[\u0000-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return Array.from(text).slice(0, CAMPAIGN_MAX_LENGTH).join('').trim() || null;
}

export function cleanCampaign(values: unknown): Campaign {
  const from = (typeof values === 'object' && values !== null ? values : {}) as Record<string, unknown>;
  return {
    utm_source: cleanCampaignValue(from.utm_source),
    utm_medium: cleanCampaignValue(from.utm_medium),
    utm_campaign: cleanCampaignValue(from.utm_campaign),
    utm_content: cleanCampaignValue(from.utm_content)
  };
}

const LABELS: Record<CampaignField, string> = { utm_source: 'Source', utm_medium: 'Medium', utm_campaign: 'Campaign', utm_content: 'Content' };

/** For the admin: "Source: facebook · Campaign: transfers", or null when there's nothing. */
export function campaignLabel(campaign: Campaign): string | null {
  return CAMPAIGN_FIELDS.filter((f) => campaign[f]).map((f) => `${LABELS[f]}: ${campaign[f]}`).join(' · ') || null;
}
