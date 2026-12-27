-- =============================================================================
-- booking_notifications.audience: the traveller and the business, apart
-- =============================================================================
-- Booking emails went out as one message with both addresses on its To: line, so
-- each saw the other's. Now each is its own outbox row (handoff Task 13), sent and
-- retried on its own:
--
--   traveller   the request's own contact email; no row when it has none (a ride
--               request with only a callback phone)
--   business    NOTIFY_EMAIL_TO
--
-- Every row from before becomes two with the same state (one was sent to both), or
-- a business row when the request has no email.
--
-- The default is for the seconds in which the old server still runs beside this
-- schema: its inserts name no audience and must not fail a visitor's request.
--
-- Idempotent: re-running it is a no-op.
-- =============================================================================

begin;

do $$
begin
  if not exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'booking_notifications' and column_name = 'audience'
  ) then
    alter table public.booking_notifications add column audience text not null default 'traveller'
      constraint booking_notifications_audience_check check (audience in ('traveller', 'business'));
    alter table public.booking_notifications drop constraint if exists booking_notifications_booking_id_event_key;
    alter table public.booking_notifications add constraint booking_notifications_booking_event_audience_key
      unique (booking_id, event, audience);

    update public.booking_notifications n set audience = 'business'
      from public.bookings b
     where b.id = n.booking_id and coalesce(btrim(b.details->>'contactEmail'), '') = '';

    insert into public.booking_notifications (id, booking_id, event, audience, status, attempts, next_attempt_at, created_at)
    select gen_random_uuid(), booking_id, event, 'business', status, attempts, next_attempt_at, created_at
      from public.booking_notifications
     where audience = 'traveller';
  end if;
end;
$$;

comment on column public.booking_notifications.audience is
  'Who this email is for: traveller (the request''s contact email) or business (NOTIFY_EMAIL_TO). Never both in one message.';

commit;
