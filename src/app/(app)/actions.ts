"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { syncAllFeeds } from "@/lib/sync";

export interface SyncState {
  message: string;
  errors: string[];
}

export async function runSync(): Promise<SyncState> {
  const supabase = await createClient();
  try {
    const r = await syncAllFeeds(supabase);
    revalidatePath("/", "layout");
    if (r.feedCount === 0 && r.errors.length === 0) {
      return {
        message: "등록된 iCal 피드가 없습니다. 숙소 관리에서 먼저 등록하세요.",
        errors: [],
      };
    }
    return {
      message: `피드 ${r.feedCount}개 동기화 완료 · 예약 ${r.reservationCount}건 반영`,
      errors: r.errors,
    };
  } catch (e) {
    return { message: "", errors: [e instanceof Error ? e.message : String(e)] };
  }
}
