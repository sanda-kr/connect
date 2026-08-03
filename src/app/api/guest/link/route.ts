import { createClient } from "@/lib/supabase/server";
import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";

export async function POST(req: NextRequest) {
  try {
    const supabase = await createClient();

    // 로그인 여부 확인 (호스트만)
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { reservationId } = await req.json();
    if (!reservationId) {
      return NextResponse.json(
        { error: "reservationId is required" },
        { status: 400 }
      );
    }

    // 예약 조회
    const { data: reservation, error: fetchErr } = await supabase
      .from("reservations")
      .select("*")
      .eq("id", reservationId)
      .single();

    if (fetchErr || !reservation) {
      return NextResponse.json(
        { error: "Reservation not found" },
        { status: 404 }
      );
    }

    // 숙소 소유자 확인 (또는 영구적으로 숙소 권한 체크 필요)
    const { data: profile } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .single();

    if (profile?.role !== "owner") {
      return NextResponse.json(
        { error: "Only property owner can create guest links" },
        { status: 403 }
      );
    }

    // 액세스 토큰 생성 (32바이트 무작위)
    const accessToken = crypto.randomBytes(32).toString("hex");

    // DB에 저장
    const { error: updateErr } = await supabase
      .from("reservations")
      .update({
        guest_access_token: accessToken,
        guest_accessed_at: null,
      })
      .eq("id", reservationId);

    if (updateErr) {
      return NextResponse.json({ error: updateErr.message }, { status: 500 });
    }

    // 게스트 링크 URL 생성
    const baseUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
    const guestUrl = `${baseUrl}/guest/${reservationId}/${accessToken}`;

    return NextResponse.json({
      success: true,
      guestUrl,
      accessToken,
      reservationId,
    });
  } catch (err) {
    console.error("[Create Guest Link] Error:", err);
    return NextResponse.json(
      { error: "Failed to create guest link" },
      { status: 500 }
    );
  }
}
