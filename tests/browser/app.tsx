// The real calendar screen in a browser, on made-up units and bookings (see check-calendar.mjs).
import React from "react";
// @ts-expect-error react-dom ships no types and the app itself never uses it
import { createRoot } from "react-dom/client";
import { View } from "react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import CalendarScreen from "@/app/(tabs)/calendar";
import { FakeSupabase } from "../fakeSupabase";

const iso = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const db = new FakeSupabase();
const units = Array.from({ length: 30 }, (_, i) => ({ id: `a${i}`, user_id: "x", building_id: `b${i % 3}`, name: `${100 + i}`, type: "1BR", max_guests: 3, room_type_id: null, created_at: "2025-01-01" }));
const rates: Record<string, Record<string, number>> = {};
for (const u of units) rates[u.id] = Object.fromEntries(Array.from({ length: 70 }, (_, n) => [iso(n), 500 + n]));
Object.assign(db.tables, {
  user_roles: [{ user_id: "me", role: "admin" }],
  user_permissions: [],
  buildings: ["Grande", "Vida", "La Vie"].map((name, i) => ({ id: `b${i}`, user_id: "x", name, address: "", created_at: `2025-01-0${i + 1}` })),
  apartments: units,
  blocked_dates: [{ id: "k", user_id: "x", apartment_id: "a4", start_date: iso(1), end_date: iso(4), reason: "Maintenance", created_at: "2025-01-01" }],
  reservations_safe: units.flatMap((u, i) =>
    [-9, -2, 5, 12].map((s, k) => ({
      id: `r${i}-${k}`, user_id: "x", apartment_id: u.id, guest_name: `Guest Number${i}`, guest_email: "", guest_phone: "", check_in: iso(s + (i % 4)), check_out: iso(s + (i % 4) + (i % 5 === 0 ? 7 : 5)),
      status: "confirmed", total_price: 1500, source: "booking", adults: 2,
    })),
  ),
});
db.functionHandler = async (name) => (name === "calendar-rates" ? { currency: "AED", rates } : {});
const g = globalThis as any;
g.__db = db;
g.__user = { id: "me", email: "me@arami.app" };

const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
g.__refetch = () => qc.invalidateQueries();
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={qc}>
    <View style={{ flex: 1 }}>
      <CalendarScreen />
    </View>
  </QueryClientProvider>,
);
