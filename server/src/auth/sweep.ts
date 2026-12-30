/**
 * Housekeeping: at boot, then hourly.
 *
 * Two kinds of delete:
 *
 * - Tidy-up. Expired sessions are already refused by `expires_at > now()`,
 *   and the rate limits read at most 24 hours back. Deleting old rows only
 *   stops the tables growing forever.
 * - Retention, which the privacy policy promises:
 *     closed enquiries    12 months after they were closed
 *     spam enquiries      30 days after they arrived
 *     ended bookings      12 months after their last change (completed,
 *                         declined, cancelled), with their history and emails
 *     open ones           12 months after their last change AND after the trip:
 *                         `new` and `contacted` enquiries, pending and confirmed
 *                         bookings. A trip still to come is never deleted.
 *
 * Then any booking emails waiting for a retry are sent.
 */
import { dispatchBookingNotifications } from '../bookings/notifications';
import { pool } from '../db';

const HOUR_MS = 60 * 60 * 1000;

export const CLOSED_INQUIRY_RETENTION = '12 months';
export const SPAM_INQUIRY_RETENTION = '30 days';
export const ENDED_BOOKING_RETENTION = '12 months';
export const OPEN_RETENTION = '12 months';

/**
 * The latest day an enquiry's trip could be, or NULL when it gives no clue. `dates` is the
 * form's travel window (`InquiryForm`), not a date, so this reads it generously:
 *
 * - "Next 3 Months" and "4-6 Months Out" count from the day it was sent;
 * - a year means the end of that year, and "Late 2026" is shown as "Late 2026 / 2027";
 * - a year in the subject, message or staff notes counts too, up to 3 years after it was
 *   sent (so "a budget of 2090" doesn't keep a row for decades).
 *
 * A wrong guess here only ever keeps a row longer.
 */
const INQUIRY_TRIP_END = `greatest(
  case when dates ilike 'next 3 months%' then created_at + interval '3 months'
       when dates ilike '4-6 months%' then created_at + interval '6 months' end,
  (select make_date(max(y[1]::int) + case when dates ilike 'late 20%' then 1 else 0 end, 12, 31)::timestamptz
     from regexp_matches(concat_ws(' ', dates, subject, message, admin_notes), '\\m(20[0-9][0-9])\\M', 'g') as y
    where y[1]::int <= extract(year from created_at) + 3)
)`;

/** What the sweep deletes of the open ones. `greatest` ignores NULLs: with no trip date, the last change decides. */
export const EXPIRED_OPEN_INQUIRY = `status in ('new', 'contacted') and not spam
  and greatest(updated_at, ${INQUIRY_TRIP_END}) < now() - interval '${OPEN_RETENTION}'`;
export const EXPIRED_OPEN_BOOKING = `status in ('pending', 'confirmed')
  and greatest(updated_at, departure_at, return_at) < now() - interval '${OPEN_RETENTION}'`;

export interface SweepResult {
  sessions: number;
  loginAttempts: number;
  inquiryAttempts: number;
  newsletterAttempts: number;
  closedInquiries: number;
  spamInquiries: number;
  openInquiries: number;
  bookingAttempts: number;
  endedBookings: number;
  openBookings: number;
}

/** One pass. Exported for the tests; the timer below runs it in production. */
export async function runSweep(): Promise<SweepResult> {
  const count = async (sql: string) => (await pool.query(sql)).rowCount ?? 0;

  const result = {
    sessions: await count('delete from public.sessions where expires_at <= now()'),
    loginAttempts: await count(
      "delete from public.login_attempts where attempted_at < now() - interval '24 hours'"
    ),
    inquiryAttempts: await count(
      "delete from public.inquiry_attempts where attempted_at < now() - interval '24 hours'"
    ),
    newsletterAttempts: await count(
      "delete from public.newsletter_attempts where window_started < now() - interval '24 hours'"
    ),
    closedInquiries: await count(
      `delete from public.inquiries
        where status = 'closed' and closed_at < now() - interval '${CLOSED_INQUIRY_RETENTION}'`
    ),
    spamInquiries: await count(
      `delete from public.inquiries
        where spam and created_at < now() - interval '${SPAM_INQUIRY_RETENTION}'`
    ),
    openInquiries: await count(`delete from public.inquiries where ${EXPIRED_OPEN_INQUIRY}`),
    bookingAttempts: await count(
      "delete from public.booking_attempts where window_started < now() - interval '24 hours'"
    ),
    endedBookings: await count(
      `delete from public.bookings
        where status in ('completed', 'declined', 'cancelled')
          and updated_at < now() - interval '${ENDED_BOOKING_RETENTION}'`
    ),
    openBookings: await count(`delete from public.bookings where ${EXPIRED_OPEN_BOOKING}`)
  };
  await dispatchBookingNotifications();
  return result;
}

async function sweep(): Promise<void> {
  try {
    const r = await runSweep();
    const parts = Object.entries(r).filter(([, n]) => n > 0);
    if (parts.length > 0) {
      // Counts only: never anything about the rows themselves.
      console.log(`[sweep] deleted ${parts.map(([what, n]) => `${n} ${what}`).join(', ')}`);
    }
  } catch (error) {
    // A failed sweep is retried next hour; it must never take the process down.
    console.error('[sweep] failed:', (error as Error).message);
  }
}

/** Starts the sweep. Call the returned function at shutdown. */
export function startSweep(): () => void {
  void sweep();
  const timer = setInterval(() => void sweep(), HOUR_MS);
  return () => clearInterval(timer);
}
