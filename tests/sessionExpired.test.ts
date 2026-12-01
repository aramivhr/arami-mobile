import { beforeEach, describe, expect, it, vi } from "vitest";

// 1 Dec 2026: info@ signed out in a browser, which (with the default "global"
// sign-out) cancelled the phone's session too. The phone kept its unexpired
// token, so send-building-email answered 401 "Unauthorized". The app now
// refreshes and retries once, and if that fails signs out locally and says so.

const fake = {
  invoke: vi.fn(),
  refreshSession: vi.fn(),
  signOut: vi.fn(async () => ({ error: null })),
};

vi.mock("react-native-url-polyfill/auto", () => ({}));
vi.mock("@react-native-async-storage/async-storage", () => ({ default: {} }));
vi.mock("react-native", () => ({ Platform: { OS: "web" }, AppState: { addEventListener: () => {} } }));
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    functions: { invoke: fake.invoke },
    auth: { refreshSession: fake.refreshSession, signOut: fake.signOut },
  }),
}));

const unauthorized = { data: null, error: { message: "Edge Function returned a non-2xx status code", context: { status: 401 } } };

describe("calling a function after the sign-in was cancelled elsewhere", () => {
  beforeEach(() => {
    fake.invoke.mockReset();
    fake.refreshSession.mockReset();
    fake.signOut.mockClear();
  });

  it("refreshes the session and retries once when the refresh works", async () => {
    const { invokeWithSession } = await import("@/lib/supabase");
    fake.invoke.mockResolvedValueOnce(unauthorized).mockResolvedValueOnce({ data: { sent: true }, error: null });
    fake.refreshSession.mockResolvedValue({ data: { session: {} }, error: null });
    const res = await invokeWithSession("send-building-email", { a: 1 });
    expect(res.data).toEqual({ sent: true });
    expect(fake.invoke).toHaveBeenCalledTimes(2);
    expect(fake.signOut).not.toHaveBeenCalled();
  });

  it("signs out this phone only and asks to sign in again when the refresh fails", async () => {
    const { invokeWithSession, SIGNED_OUT_MESSAGE } = await import("@/lib/supabase");
    fake.invoke.mockResolvedValue(unauthorized);
    fake.refreshSession.mockResolvedValue({ data: { session: null }, error: { message: "Invalid Refresh Token" } });
    await expect(invokeWithSession("send-building-email", {})).rejects.toThrow(SIGNED_OUT_MESSAGE);
    expect(fake.invoke).toHaveBeenCalledTimes(1);
    expect(fake.signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("leaves other errors alone", async () => {
    const { invokeWithSession } = await import("@/lib/supabase");
    const forbidden = { data: null, error: { message: "x", context: { status: 403 } } };
    fake.invoke.mockResolvedValue(forbidden);
    expect(await invokeWithSession("send-building-email", {})).toBe(forbidden);
    expect(fake.refreshSession).not.toHaveBeenCalled();
  });
});
