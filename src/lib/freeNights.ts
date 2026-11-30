// Dashboard "Today's Available Units": how long a free unit stays free, the
// same rule as the website (src/lib/free-nights.ts). Dates are "YYYY-MM-DD".
// A reservation occupies check_in (inclusive) to check_out (exclusive); a
// block occupies start_date to end_date (inclusive).

import { nightsBetween, shortDate } from "@/lib/dates";

export interface FreeRun {
  /** Nights free starting tonight; null when nothing is booked or blocked ahead. */
  nights: number | null;
  /** First date that is taken (the next check-in or block start); null when none. */
  until: string | null;
}

export function freeRunFrom(
  today: string,
  apartmentId: string,
  reservations: readonly { apartment_id: string; check_in: string; check_out: string; status: string }[],
  blocks: readonly { apartment_id: string; start_date: string; end_date: string }[],
): FreeRun {
  let until: string | null = null;
  const take = (d: string) => {
    if (!until || d < until) until = d;
  };
  for (const r of reservations) {
    if (r.apartment_id !== apartmentId || r.status === "cancelled" || r.check_out <= today) continue;
    take(r.check_in <= today ? today : r.check_in);
  }
  for (const b of blocks) {
    if (b.apartment_id !== apartmentId || b.end_date < today) continue;
    take(b.start_date <= today ? today : b.start_date);
  }
  if (!until) return { nights: null, until: null };
  return { nights: nightsBetween(today, until), until };
}

/** The line the website shows next to each available unit. */
export function freeRunLabel(f: FreeRun): string {
  if (f.nights === null) return "Free · no bookings ahead";
  if (f.nights === 0) return "Blocked today";
  return `Free ${f.nights} night${f.nights === 1 ? "" : "s"} · until ${shortDate(f.until!)}`;
}
