import { createAdminClient } from "@/lib/supabase/admin";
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
    const result = await syncAllFeeds(supabase);

    return NextResponse.json({
      success: true,
      feedCount: result.feedCount,
      reservationCount: result.reservationCount,
      errors: result.errors,
    });
  } catch (err) {
    console.error("[Cron] Sync error:", err);
    return NextResponse.json({ error: "Sync failed" }, { status: 500 });
  }
}
