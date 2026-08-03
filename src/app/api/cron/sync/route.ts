import { createAdminClient } from "@/lib/supabase/admin";
import { expireOverdueOffers, startPendingAssignments } from "@/lib/assignment";
import { syncAllFeeds } from "@/lib/sync";
import { NextRequest, NextResponse } from "next/server";

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;

  // Vercel Cron은 Authorization: Bearer <CRON_SECRET> 헤더를 붙여 호출한다.
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const supabase = createAdminClient();

    // 예약 동기화 → 응답 시간이 지난 요청 정리 → 새 태스크에 배정 시작 순서로 처리한다.
    const result = await syncAllFeeds(supabase);
    const expired = await expireOverdueOffers(supabase);
    const started = await startPendingAssignments(supabase);

    return NextResponse.json({
      success: true,
      feedCount: result.feedCount,
      reservationCount: result.reservationCount,
      expiredOffers: expired,
      startedAssignments: started,
      errors: result.errors,
    });
  } catch (err) {
    console.error("[Cron] Sync error:", err);
    return NextResponse.json({ error: "Sync failed" }, { status: 500 });
  }
}
