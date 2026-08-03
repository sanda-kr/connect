import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { getSupabaseConfig } from "./config";

// 크론처럼 사용자 세션이 없는 서버 작업용 클라이언트.
// 현재 RLS 정책이 모두 `to authenticated`라 익명 키로는 피드를 읽을 수 없다.
// service_role 키는 RLS를 우회하므로 서버에서만, 인증된 경로에서만 사용한다.
export function createAdminClient() {
  const { url } = getSupabaseConfig();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!url || !serviceKey) {
    throw new Error(
      "NEXT_PUBLIC_SUPABASE_URL과 SUPABASE_SERVICE_ROLE_KEY가 설정되어야 합니다."
    );
  }

  return createSupabaseClient(url, serviceKey, {
    auth: { persistSession: false },
  });
}
