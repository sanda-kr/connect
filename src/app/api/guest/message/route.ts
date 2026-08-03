import { createClient } from "@/lib/supabase/server";
import { NextRequest, NextResponse } from "next/server";

export async function POST(req: NextRequest) {
  try {
    const { reservationId, accessToken, body } = await req.json();

    if (!reservationId || !accessToken || !body?.trim()) {
      return NextResponse.json(
        { error: "reservationId, accessToken, and body are required" },
        { status: 400 }
      );
    }

    const supabase = await createClient();

    // 액세스 토큰 검증
    const { data: reservation, error: fetchErr } = await supabase
      .from("reservations")
      .select(
        "id, guest_access_token, property_id, guest_name, guest_email, guest_accessed_at"
      )
      .eq("id", reservationId)
      .single();

    if (fetchErr || !reservation) {
      return NextResponse.json(
        { error: "Reservation not found" },
        { status: 404 }
      );
    }

    if (reservation.guest_access_token !== accessToken) {
      return NextResponse.json({ error: "Invalid access token" }, { status: 401 });
    }

    // 게스트 액세스 기록
    if (!reservation.guest_accessed_at) {
      await supabase
        .from("reservations")
        .update({ guest_accessed_at: new Date().toISOString() })
        .eq("id", reservationId);
    }

    // 메시지 저장
    const { error: insertErr } = await supabase
      .from("messages")
      .insert({
        property_id: reservation.property_id,
        reservation_id: reservationId,
        source: "direct",
        sent_by: "guest",
        sent_by_id: null,
        guest_name: reservation.guest_name,
        guest_email: reservation.guest_email,
        body: body.trim(),
      });

    if (insertErr) {
      console.error("[Guest Message] Error:", insertErr);
      return NextResponse.json({ error: insertErr.message }, { status: 500 });
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("[Guest Message] Error:", err);
    return NextResponse.json(
      { error: "Failed to send message" },
      { status: 500 }
    );
  }
}
