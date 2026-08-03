import { createBrowserClient } from "@supabase/ssr";
import { createFallbackClient, getSupabaseConfig, hasSupabaseConfig } from "./config";

export function createClient() {
  if (!hasSupabaseConfig()) {
    return createFallbackClient();
  }

  const { url, key } = getSupabaseConfig();

  return createBrowserClient(url!, key!);
}
