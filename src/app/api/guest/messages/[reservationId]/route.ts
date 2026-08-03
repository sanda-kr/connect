import { createClient } from "@/lib/supabase/server";
import { NextRequest, NextResponse } from "next/server";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ reservationId: string }> }
) {
  try {
    const { reservationId } = await params;
    const accessToken = req.nextUrl.searchParams.get("token");

    if (!accessToken) {
      return NextResponse.json(
        { error: "Access token is required" },
        { status: 400 }
      );
    }

    const supabase = await createClient();

    // 액세스 토큰 검증
    const { data: reservation, error: fetchErr } = await supabase
      .from("reservations")
      .select("*")
      .eq("id", reservationId)
      .eq("guest_access_token", accessToken)
      .single();

    if (fetchErr || !reservation) {
      return NextResponse.json(
        { error: "Reservation not found or invalid token" },
        { status: 404 }
      );
    }

    // 해당 예약의 메시지 조회
    const { data: messages, error: messagesErr } = await supabase
      .from("messages")
      .select("*")
      .eq("reservation_id", reservationId)
      .order("created_at", { ascending: true });

    if (messagesErr) {
      return NextResponse.json(
        { error: messagesErr.message },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      reservation: {
        id: reservation.id,
        summary: reservation.summary,
        checkin: reservation.checkin,
        checkout: reservation.checkout,
      },
      messages: messages || [],
    });
  } catch (err) {
    console.error("[Get Guest Messages] Error:", err);
    return NextResponse.json(
      { error: "Failed to fetch messages" },
      { status: 500 }
    );
  }
}
