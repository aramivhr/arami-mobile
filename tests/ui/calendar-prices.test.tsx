import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import React from "react";
import CalendarScreen from "@/app/(tabs)/calendar";
import { APARTMENTS, BUILDINGS, byLabel, press, render, setup, textOf, type, type Role } from "./harness";

// Nightly prices on the calendar, as on the website's calendar: read from
// Channex (what PriceLabs set) through the calendar-rates function, shown on
// free nights from today on to staff who can see financials, and changed one
// night at a time by admins (a second tap confirms).

beforeAll(() => vi.useFakeTimers({ toFake: ["Date"] }));
afterAll(() => vi.useRealTimers());

const tables = () => ({
  buildings: BUILDINGS,
  apartments: APARTMENTS,
  reservations_safe: [
    { id: "r1", user_id: "x", apartment_id: "a3", guest_name: "Konstantin Kuznetsov", guest_email: "", guest_phone: "", check_in: "2026-03-09", check_out: "2026-03-12", status: "confirmed", total_price: 1500, source: "booking", adults: 2, children: 1 },
  ],
  blocked_dates: [],
});

function prices(db: ReturnType<typeof setup>) {
  const rates: Record<string, Record<string, number>> = {
    a2: { "2026-03-07": 500, "2026-03-10": 643.4, "2026-03-11": 1250 },
    a4: { "2026-03-10": 760 },
  };
  db.functionHandler = async (name, body) => {
    if (name !== "calendar-rates") return {};
    if (body.action === "set") return { ok: true, price: body.price, applies_to: ["1501", "B-302"] };
    return { currency: "AED", rates };
  };
}

const cellWith = (r: Awaited<ReturnType<typeof render>>["r"], text: string) =>
  r.root.findAll((n) => (n.type as unknown) === "Pressable" && typeof n.props.onPress === "function" && textOf(n) === text);

describe("Calendar prices", () => {
  it.each(["super_admin", "admin"] as const)("%s sees free nights' prices and changes one", async (role) => {
    vi.setSystemTime(Date.UTC(2026, 2, 8, 8));
    const db = setup(role, { show_financial: true }, tables());
    prices(db);
    const { r, unmount } = await render(<CalendarScreen />);
    const text = textOf(r);
    // Rounded, with AED; past nights (Mar 7) show none.
    expect(text).toContain("AED 643");
    expect(text).toContain("AED 1,250");
    expect(text).toContain("AED 760");
    expect(text).not.toContain("AED 500");
    const read = db.functionCalls.find((c) => c.name === "calendar-rates");
    expect(read?.body.from).toBe("2026-03-08");
    // Booking bars show the whole name and the number of guests.
    expect(text).toContain("1,500 · Konstantin Kuznetsov · 3 guests");

    await press(cellWith(r, "AED 643")[0]);
    expect(textOf(r)).toContain("Price for 2026-03-10");
    expect(textOf(r)).toContain("Now AED 643.");
    expect(byLabel(r, "Price for the night")[0].props.value).toBe("643");
    await type(byLabel(r, "Price for the night")[0], "700");
    const save = () => r.root.findAll((n) => typeof n.type === "string" && typeof n.props.onPress === "function" && /^(Save Price|Confirm)$/.test(textOf(n))).pop()!;
    await press(save());
    // First tap asks to confirm; nothing sent yet.
    expect(textOf(r)).toContain("Set AED 700 on all channels for this night?");
    expect(db.functionCalls.filter((c) => c.body?.action === "set")).toHaveLength(0);
    await press(save());
    expect(db.functionCalls.filter((c) => c.body?.action === "set").map((c) => c.body)).toEqual([
      { action: "set", apartment_id: "a2", date: "2026-03-10", price: 700 },
    ]);
    // Both units sharing the price update at once.
    const after = textOf(r);
    expect(after).not.toContain("AED 643");
    expect(after.split("AED 700").length - 1).toBe(1); // a3 is booked that night, so only 1501 shows it
    await unmount();
  });

  it("staff with financials but no admin role see prices and can't change them", async () => {
    vi.setSystemTime(Date.UTC(2026, 2, 8, 8));
    const db = setup("owner", { show_financial: true }, tables());
    prices(db);
    const { r, unmount } = await render(<CalendarScreen />);
    expect(textOf(r)).toContain("AED 643");
    await press(cellWith(r, "AED 643")[0]);
    expect(textOf(r)).toContain("AED 643 a night");
    expect(byLabel(r, "Price for the night")).toHaveLength(0);
    await unmount();
  });

  it.each([["owner", false]] as [Role, boolean][])("%s without financials sees no prices", async (role, fin) => {
    vi.setSystemTime(Date.UTC(2026, 2, 8, 8));
    const db = setup(role, { show_financial: fin }, tables());
    prices(db);
    const { r, unmount } = await render(<CalendarScreen />);
    expect(textOf(r)).not.toContain("AED");
    expect(db.functionCalls.filter((c) => c.name === "calendar-rates")).toHaveLength(0);
    await unmount();
  });
});

describe("Calendar labels", () => {
  it("labels stay on their own bar and never run into each other", async () => {
    vi.setSystemTime(Date.UTC(2026, 11, 3, 8));
    const stay = (id: string, ci: string, co: string, name: string) => ({
      id, user_id: "x", apartment_id: "a1", guest_name: name, guest_email: "", guest_phone: "", check_in: ci, check_out: co, status: "confirmed", total_price: 900, source: "booking", adults: 2,
    });
    setup("admin", {}, {
      ...tables(),
      reservations_safe: [
        stay("s1", "2026-12-02", "2026-12-06", "Laura Borsboom"),
        stay("s2", "2026-12-05", "2026-12-09", "Yuri Ostrov"),
        stay("s3", "2026-12-09", "2026-12-10", "Ann Bee"),
      ],
    });
    const { r, unmount } = await render(<CalendarScreen />);
    const labels = r.root.findAll((n) => (n.type as unknown) === "View" && n.props.pointerEvents === "none" && n.props.style?.position === "absolute");
    const boxes = labels.map((l) => ({ t: textOf(l), a: l.props.style.left as number, b: (l.props.style.left as number) + (l.props.style.width as number) })).sort((x, y) => x.a - y.a);
    expect(boxes.map((b) => b.t)).toEqual([
      expect.stringContaining("Laura Borsboom"),
      expect.stringContaining("OVERBOOKING · Yuri"),
      expect.stringContaining("Yuri Ostrov"),
      expect.stringContaining("Ann Bee"),
    ]);
    for (let i = 1; i < boxes.length; i++) expect(boxes[i].a).toBeGreaterThanOrEqual(boxes[i - 1].b);
    await unmount();
  });
});
