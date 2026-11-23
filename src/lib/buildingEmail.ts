// The email to a building's management before anyone goes into a unit, the
// same text the website previews and its send-building-email function sends.
// Ported from rent-halo-system supabase/functions/_shared/building-email.ts;
// tests/buildingEmail.test.ts checks it against the website's copy.

export const CONTACT = {
  company: "Arami VHR",
  phone: "+971 54 202 5537",
  email: "arami.vhr@gmail.com",
  website: "www.aramivhr.com",
};

/** A random v4 UUID for request_id (the function only checks the format). */
export function newRequestId(rand: () => number = Math.random): string {
  const hex = Array.from({ length: 32 }, () => Math.floor(rand() * 16).toString(16));
  hex[12] = "4";
  hex[16] = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  const s = hex.join("");
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`;
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2027-02-26" -> "Fri 26 Feb 2027". */
export function longDate(day: string): string {
  const d = new Date(`${String(day).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return String(day);
  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

export const BUILDING_EMAIL_PURPOSES = ["check_in", "modification", "cleaning", "maintenance", "inspection"] as const;
export type BuildingEmailPurpose = (typeof BUILDING_EMAIL_PURPOSES)[number];

export const PURPOSE_LABEL: Record<BuildingEmailPurpose, string> = {
  check_in: "Guest check-in",
  modification: "Reservation modification",
  cleaning: "Cleaning",
  maintenance: "Maintenance",
  inspection: "Inspection",
};

/** Purposes about a guest's stay; the others are a visit on one day. */
export const isStayPurpose = (p: BuildingEmailPurpose) => p === "check_in" || p === "modification";

export interface BuildingEmailInput {
  purpose: BuildingEmailPurpose;
  buildingName: string;
  unit: string;
  guestName?: string;
  guestPhone?: string;
  checkIn?: string;
  checkOut?: string;
  /** Day of a cleaning, maintenance or inspection visit. */
  visitDate?: string;
  /** Who is coming for a visit, e.g. the cleaners' names. */
  visitors?: string;
  notes?: string;
  idCount: number;
}

const has = (s?: string) => !!s && s.trim() !== "";

/** What's still needed before the email can go, in the portal's words. */
export function missingFields(i: BuildingEmailInput): string[] {
  const missing: string[] = [];
  if (!has(i.unit)) missing.push("unit");
  if (isStayPurpose(i.purpose)) {
    if (!has(i.guestName)) missing.push("guest name");
    if (!has(i.guestPhone)) missing.push("guest phone");
    if (!has(i.checkIn)) missing.push("check-in date");
    if (!has(i.checkOut)) missing.push("check-out date");
    else if (has(i.checkIn) && i.checkOut! <= i.checkIn!) missing.push("a check-out after check-in");
  } else if (!has(i.visitDate)) {
    missing.push("date");
  }
  if (i.idCount < 1) missing.push("passport or ID pictures");
  return missing;
}

export function buildBuildingEmail(i: BuildingEmailInput) {
  const label = PURPOSE_LABEL[i.purpose];
  const stay = isStayPurpose(i.purpose);
  const when = stay ? `${longDate(i.checkIn!)} to ${longDate(i.checkOut!)}` : longDate(i.visitDate!);
  const subject = `${label} – Unit ${i.unit.trim()}, ${i.buildingName} – ${when}`;

  const intro = stay
    ? i.purpose === "check_in"
      ? `Kindly note the following guest check-in and allow them access to the unit.`
      : `Kindly note the following change to a guest's reservation and update your records.`
    : `Kindly allow access to the unit for the following ${label.toLowerCase()} visit.`;

  const lines: { label: string; value: string }[] = [
    { label: "Purpose of visit", value: label },
    { label: "Unit number", value: i.unit.trim() },
  ];
  if (stay) {
    lines.push(
      { label: "Guest name", value: i.guestName!.trim() },
      { label: "Guest phone", value: i.guestPhone!.trim() },
      { label: "Check-in", value: longDate(i.checkIn!) },
      { label: "Check-out", value: longDate(i.checkOut!) },
    );
  } else {
    lines.push({ label: "Date", value: longDate(i.visitDate!) });
    if (has(i.visitors)) lines.push({ label: "Visitors", value: i.visitors!.trim() });
  }
  if (has(i.notes)) lines.push({ label: "Notes", value: i.notes!.trim() });
  const ids = `${i.idCount} passport/ID ${i.idCount === 1 ? "copy" : "copies"} attached.`;

  const signature = [CONTACT.company, CONTACT.phone, CONTACT.email];
  const text = [
    `Dear ${i.buildingName} Management,`,
    "",
    intro,
    "",
    ...lines.map((l) => `${l.label}: ${l.value}`),
    "",
    ids,
    "",
    "Thank you.",
    "",
    "Best regards,",
    ...signature,
  ].join("\n");

  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const html = `<div style="font-family:Arial,sans-serif;font-size:14px;color:#222">
<p>Dear ${esc(i.buildingName)} Management,</p>
<p>${esc(intro)}</p>
<table cellpadding="4" style="border-collapse:collapse">${lines
    .map((l) => `<tr><td style="color:#666;padding-right:16px">${esc(l.label)}</td><td><b>${esc(l.value).replace(/\n/g, "<br>")}</b></td></tr>`)
    .join("")}</table>
<p>${esc(ids)}</p>
<p>Thank you.</p>
<p>Best regards,<br>${signature.map(esc).join("<br>")}</p>
</div>`;

  return { subject, text, html };
}

const ONE_EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;

/**
 * The addresses in a building's (or unit's) email field, same as the website:
 * it can hold several, separated by commas, semicolons or spaces, and the
 * email goes to all of them.
 */
export function emailAddresses(field: string | null | undefined): string[] {
  const out = String(field ?? "").split(/[\s,;]+/).map((s) => s.trim()).filter((s) => ONE_EMAIL.test(s));
  return [...new Set(out.map((s) => s.toLowerCase()))].map((l) => out.find((s) => s.toLowerCase() === l)!);
}

/** The addresses the website sends to: the unit's own building email(s), else the building's. */
export function buildingEmailTo(apartment?: { building_email?: string | null } | null, building?: { email?: string | null } | null) {
  return emailAddresses(apartment?.building_email || building?.email).join(", ");
}
