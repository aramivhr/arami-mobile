import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import React from "react";
import CalendarScreen from "@/app/(tabs)/calendar";
import { APARTMENTS, BUILDINGS, byLabel, press, render, setup, textOf, type } from "./harness";

// Nightly prices on the calendar: shown on free nights and changed from the
// free-date sheet, for admins and super admins (owners never see them).

beforeAll(() => vi.useFakeTimers({ toFake: ["Date"] }));
afterAll(() => vi.useRealTimers());

const tables = () => ({
  buildings: BUILDINGS,
  apartments: APARTMENTS,
  reservations_safe: [
    { id: "r1", user_id: "x", apartment_id: "a3", guest_name: "Konstantin Kuznetsov", guest_email: "", guest_phone: "", check_in: "2026-03-09", check_out: "2026-03-12", status: "confirmed", total_price: 1500, source: "booking", adults: 2, children: 1 },
  ],
  blocked_dates: [],
  rate_plans: [
    { id: "rp-new", room_type_id: "g1", created_at: "2026-02-01T00:00:00Z" },
    { id: "rp1", room_type_id: "g1", created_at: "2025-01-01T00:00:00Z" },
  ],
  daily_rates: [
    { id: "d1", user_id: "x", room_type_id: "g1", rate_plan_id: "rp1", date: "2026-03-10", rate: 643, currency: "AED" },
    { id: "d2", user_id: "x", room_type_id: "g1", rate_plan_id: "rp-new", date: "2026-03-10", rate: 999, currency: "AED" },
  ],
});

describe("Calendar prices", () => {
  it.each(["super_admin", "admin"] as const)("%s sees the price of free nights and can change it", async (role) => {
    vi.setSystemTime(Date.UTC(2026, 2, 8, 8));
    const db = setup(role, { show_financial: true }, tables());
    const { r, unmount } = await render(<CalendarScreen />);
    const text = textOf(r);
    // Unit 1501 (room type g1) is free on Mar 10: the first rate plan's price, like the website.
    expect(text).toContain("AED 643");
    expect(text).not.toContain("AED 999");
    // Booking bars show the whole name and the number of guests.
    expect(text).toContain("1,500 · Konstantin Kuznetsov · 3 guests");

    // Tap 1501 on Mar 10 and set a new price for Mar 10 – 12.
    const cells = r.root.findAll((n) => (n.type as unknown) === "Pressable" && textOf(n) === "AED 643");
    expect(cells).toHaveLength(1);
    await press(cells[0]);
    expect(textOf(r)).toContain("Price per night (AED)");
    expect(byLabel(r, "Price per night")[0].props.value).toBe("643");
    await type(byLabel(r, "Price per night")[0], "700");
    const sheet = r.root.findAll((n) => (n.type as unknown) === "RangePicker" || (typeof n.type === "function" && (n.type as any).name === "RangePicker"))[0];
    await (await import("react-test-renderer")).act(async () => sheet.props.onChange("2026-03-10", "2026-03-12"));
    const save = r.root.findAll((n) => typeof n.type === "string" && typeof n.props.onPress === "function" && textOf(n) === "Save Price");
    await press(save[save.length - 1]);
    const rows = db.tables.daily_rates.filter((x) => x.rate_plan_id === "rp1").sort((a, b) => a.date.localeCompare(b.date));
    expect(rows.map((x) => [x.date, x.rate, x.room_type_id, x.user_id])).toEqual([
      ["2026-03-10", 700, "g1", "me"],
      ["2026-03-11", 700, "g1", "me"],
      ["2026-03-12", 700, "g1", "me"],
    ]);
    expect(textOf(r)).toContain("AED 700");
    await unmount();
  });

  it.each(["owner"] as const)("%s sees no prices and no price field", async (role) => {
    vi.setSystemTime(Date.UTC(2026, 2, 8, 8));
    setup(role, { show_financial: true, can_add_reservations: true }, tables());
    const { r, unmount } = await render(<CalendarScreen />);
    expect(textOf(r)).not.toContain("AED 643");
    const free = r.root.findAll((n) => (n.type as unknown) === "Pressable" && typeof n.props.onPress === "function" && n.props.style?.backgroundColor && n.children.length === 0);
    await press(free[0]);
    expect(textOf(r)).toContain("Available Date");
    expect(textOf(r)).not.toContain("Price per night");
    await unmount();
  });
});
