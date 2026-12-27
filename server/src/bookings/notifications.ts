/**
 * Booking status emails: an outbox (`booking_notifications`), filled in the
 * same transaction as the status change and sent through Resend, as the
 * enquiry emails are.
 *
 * The traveller and the business each have their own row, so their own message
 * (0034): neither address is ever in the other's email, in any header. Each row
 * is sent, recorded and retried on its own: 15 minutes later, by the next send
 * or the hourly sweep, at most five times. One failing never sends the other
 * again. `sent` means Resend accepted it.
 *
 * The email holds the reference and the status only: no pickup, stops or
 * coordinates. Nothing about the request reaches the logs.
 */
import type { Pool, PoolClient } from 'pg';

import { emailSender } from '../../../shared/brand';
import { loadBrand } from '../brand';
import { pool } from '../db';
import { notifyConfig, type NotifyConfig } from '../env';
import { RESEND_EMAILS_ENDPOINT } from '../inquiries/notify';

/** The most emails one pass sends; the rest wait for the next. */
const PER_PASS = 20;

export type BookingEmailAudience = 'traveller' | 'business';

interface OutboxRow {
  id: string;
  event: string;
  audience: BookingEmailAudience;
  reference: string;
  email: string | null;
}

/**
 * Queues a status change's emails (`event` is `version:status`): the business's, and the
 * traveller's when the request has an email address. Again for the same event: nothing new.
 */
export async function queueBookingEmails(db: Pool | PoolClient, bookingId: string, event: string): Promise<void> {
  await db.query(
    `insert into public.booking_notifications (id, booking_id, event, audience)
       select gen_random_uuid(), b.id, $2, a.audience
         from public.bookings b cross join (values ('traveller'), ('business')) as a(audience)
        where b.id = $1 and (a.audience = 'business' or coalesce(btrim(b.details->>'contactEmail'), '') <> '')
       on conflict do nothing`,
    [bookingId, event]
  );
}

/** The body: what each reader can act on. */
function bodyText(row: OutboxRow, status: string, siteUrl: string | null): string {
  const head = `Booking reference: ${row.reference}\nStatus: ${status}\n`;
  if (row.audience === 'traveller') {
    return (
      head +
      'A pending request is not a confirmed reservation. Open the booking page in the browser you used to send the request to see its current status.'
    );
  }
  return head + (siteUrl ? `Read it here: ${siteUrl}/admin/bookings` : 'Open the admin panel and go to Bookings to read it.');
}

let running = false;

export async function dispatchBookingNotifications(
  config: NotifyConfig | null = notifyConfig,
  send: typeof fetch = fetch
): Promise<void> {
  if (!config || running) return;
  running = true;
  const client = await pool.connect().catch(() => null);
  if (!client) {
    running = false;
    return;
  }
  try {
    const brand = await loadBrand(client);
    // One row per transaction: what was sent is recorded before the next one goes out.
    for (let i = 0; i < PER_PASS; i++) {
      await client.query('begin');
      const { rows } = await client.query<OutboxRow>(
        `select n.id, n.event, n.audience, b.reference, b.details->>'contactEmail' as email
           from public.booking_notifications n join public.bookings b on b.id = n.booking_id
          where n.status <> 'sent' and n.attempts < 5 and n.next_attempt_at <= now()
            and (n.audience = 'business' or coalesce(btrim(b.details->>'contactEmail'), '') <> '')
          order by n.created_at, n.audience limit 1
          for update of n skip locked`
      );
      const n = rows[0];
      if (!n) {
        await client.query('commit');
        break;
      }
      const status = n.event.split(':')[1];
      let sent = false;
      try {
        const response = await send(RESEND_EMAILS_ENDPOINT, {
          method: 'POST',
          // The row's id: a retry of this email can't send it twice.
          headers: { Authorization: `Bearer ${config.resendApiKey}`, 'Content-Type': 'application/json', 'Idempotency-Key': n.id },
          body: JSON.stringify({
            from: emailSender(config.from, brand),
            to: n.audience === 'traveller' ? [n.email] : config.to,
            subject: `${brand.name} booking ${status}`,
            text: bodyText(n, status, config.siteUrl)
          }),
          signal: AbortSignal.timeout(10_000)
        });
        sent = response.ok;
      } catch {
        // Recorded below, and retried.
      }
      await client.query(
        "update public.booking_notifications set status = $2, attempts = attempts + 1, next_attempt_at = now() + interval '15 minutes' where id = $1",
        [n.id, sent ? 'sent' : 'failed']
      );
      await client.query('commit');
      if (!sent) console.error(`[booking-notify] delivery to the ${n.audience} failed; it will be retried.`);
    }
  } catch {
    await client.query('rollback').catch(() => undefined);
    console.error('[booking-notify] the outbox is unavailable.');
  } finally {
    client.release();
    running = false;
  }
}
