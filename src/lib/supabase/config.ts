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

export function createFallbackClient() {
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
      }),
    },
  };
}
