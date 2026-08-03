import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { createFallbackClient, getSupabaseConfig, hasSupabaseConfig } from "./config";

export async function createClient() {
  const cookieStore = await cookies();

  if (!hasSupabaseConfig()) {
    return createFallbackClient();
  }

  const { url, key } = getSupabaseConfig();

  return createServerClient(url!, key!, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options)
          );
        } catch {
          // 서버 컴포넌트에서 호출된 경우 쿠키 쓰기가 불가능하지만,
          // proxy에서 세션을 갱신하므로 무시해도 된다.
        }
      },
    },
  });
}
