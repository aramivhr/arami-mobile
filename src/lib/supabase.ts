import "react-native-url-polyfill/auto";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { createClient } from "@supabase/supabase-js";
import { AppState, Platform } from "react-native";

// The same Supabase project the website uses (Lovable Cloud). The app only uses
// the public key and each person's own login, so it has exactly the access the
// website gives that person.
const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL!;
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY!;

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    storage: Platform.OS === "web" ? undefined : AsyncStorage,
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
  },
});

// Only refresh the session while the app is in the foreground.
if (Platform.OS !== "web") {
  AppState.addEventListener("change", (state) => {
    if (state === "active") supabase.auth.startAutoRefresh();
    else supabase.auth.stopAutoRefresh();
  });
}

export const SIGNED_OUT_MESSAGE = "Your sign-in has expired. Please sign in again, then try once more.";

/**
 * Calls one of the website's edge functions with the signed-in user's token.
 * If the function says the sign-in is no longer valid (401), the session is
 * refreshed and the call tried once more. When the refresh fails too (the
 * account was signed out elsewhere), the phone signs out so the login screen
 * shows, and the error says to sign in again instead of "Unauthorized".
 */
export async function invokeWithSession<T = any>(name: string, body: Record<string, unknown>) {
  let res = await supabase.functions.invoke<T>(name, { body });
  if (statusOf(res.error) === 401) {
    const { data, error } = await supabase.auth.refreshSession();
    if (error || !data.session) {
      await supabase.auth.signOut({ scope: "local" });
      throw new Error(SIGNED_OUT_MESSAGE);
    }
    res = await supabase.functions.invoke<T>(name, { body });
    if (statusOf(res.error) === 401) throw new Error(SIGNED_OUT_MESSAGE);
  }
  return res;
}

function statusOf(error: unknown): number | undefined {
  return (error as { context?: { status?: number } } | null)?.context?.status;
}

/** Calls one of the website's edge functions with the signed-in user's token. */
export async function invokeFunction<T>(name: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await invokeWithSession<any>(name, body);
  if (error) throw error;
  if (data?.error) throw new Error(typeof data.error === "string" ? data.error : "Request failed");
  return data as T;
}
