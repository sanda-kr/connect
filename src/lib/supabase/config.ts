import type { SupabaseClient } from "@supabase/supabase-js";

const missingConfigMessage =
  "Supabase 환경 변수가 설정되지 않았습니다. NEXT_PUBLIC_SUPABASE_URL과 NEXT_PUBLIC_SUPABASE_ANON_KEY(또는 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY)를 .env.local에 설정하세요.";

export function getSupabaseConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key =
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();

  return { url, key };
}

export function hasSupabaseConfig() {
  const { url, key } = getSupabaseConfig();
  return Boolean(url && key);
}

export function getSupabaseConfigErrorMessage() {
  return missingConfigMessage;
}

// 환경 변수가 없을 때도 앱이 죽지 않고 안내 메시지를 반환하도록 하는 대체 클라이언트.
// 실제 SupabaseClient의 일부 메서드만 구현하므로 호출부 타입을 맞추기 위해 단언한다.
export function createFallbackClient(): SupabaseClient {
  const queryBuilder = {
    select() {
      return queryBuilder;
    },
    eq() {
      return queryBuilder;
    },
    order() {
      return queryBuilder;
    },
    in() {
      return queryBuilder;
    },
    lte() {
      return queryBuilder;
    },
    gte() {
      return queryBuilder;
    },
    single: async () => ({
      data: null,
      error: { message: missingConfigMessage },
    }),
    maybeSingle: async () => ({
      data: null,
      error: { message: missingConfigMessage },
    }),
    insert: async () => ({
      data: null,
      error: { message: missingConfigMessage },
    }),
    upsert: async () => ({
      data: null,
      error: { message: missingConfigMessage },
    }),
    update: async () => ({
      data: null,
      error: { message: missingConfigMessage },
    }),
    delete: () => queryBuilder,
  };

  return {
    auth: {
      getUser: async () => ({
        data: { user: { id: "missing" } },
        error: null,
      }),
      signInWithPassword: async () => ({
        data: { user: null, session: null },
        error: { message: missingConfigMessage },
      }),
      signUp: async () => ({
        data: { user: null, session: null },
        error: { message: missingConfigMessage },
      }),
      signOut: async () => ({ error: null }),
    },
    from: () => queryBuilder,
    storage: {
      from: () => ({
        upload: async () => ({ error: { message: missingConfigMessage } }),
        remove: async () => ({ error: { message: missingConfigMessage } }),
        getPublicUrl: () => ({ data: { publicUrl: "" } }),
        createSignedUrls: async () => ({
          data: [],
          error: { message: missingConfigMessage },
        }),
      }),
    },
  } as unknown as SupabaseClient;
}
