-- =============================================================================
-- inquiries and bookings: which advert or link the request came from
-- =============================================================================
-- The utm_source, utm_medium, utm_campaign and utm_content of the address the visit
-- started on (shared/campaign.ts, handoff Tasks 12 to 14), so the business can see
-- which adverts bring enquiries. Labels we choose ourselves, not personal data; click
-- IDs are never stored. NULL: no label, or a row from before this.
--
-- They're deleted with their row (server/src/auth/sweep.ts).
--
-- Idempotent: re-running it is a no-op.
-- =============================================================================

begin;

alter table public.inquiries
  add column if not exists utm_source   text check (length(utm_source)   between 1 and 100),
  add column if not exists utm_medium   text check (length(utm_medium)   between 1 and 100),
  add column if not exists utm_campaign text check (length(utm_campaign) between 1 and 100),
  add column if not exists utm_content  text check (length(utm_content)  between 1 and 100);

alter table public.bookings
  add column if not exists utm_source   text check (length(utm_source)   between 1 and 100),
  add column if not exists utm_medium   text check (length(utm_medium)   between 1 and 100),
  add column if not exists utm_campaign text check (length(utm_campaign) between 1 and 100),
  add column if not exists utm_content  text check (length(utm_content)  between 1 and 100);

commit;
