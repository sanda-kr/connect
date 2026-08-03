import { createClient } from "@/lib/supabase/server";
import { NextRequest, NextResponse } from "next/server";

interface ICalEvent {
  uid: string;
  summary: string;
  dtstart: string;
  dtend: string;
}

function toICS(events: ICalEvent[]): string {
  const now = new Date().toISOString().replace(/[-:]/g, "").split(".")[0] + "Z";
  const eventLines = events.map((ev) => {
    // YYYY-MM-DD 형식의 날짜를 YYYYMMDD로 변환 (종일 이벤트)
    const dtstart = ev.dtstart.replace(/-/g, "");
    const dtend = ev.dtend.replace(/-/g, "");

    return `BEGIN:VEVENT
DTSTART;VALUE=DATE:${dtstart}
DTEND;VALUE=DATE:${dtend}
UID:${ev.uid}
DTSTAMP:${now}
SUMMARY:${escapeICS(ev.summary)}
CREATED:${now}
LAST-MODIFIED:${now}
END:VEVENT`;
  });

  return `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Connect//Booking Manager//EN
CALSCALE:GREGORIAN
METHOD:PUBLISH
X-WR-CALNAME:Connect Reservations
X-WR-TIMEZONE:Asia/Seoul
X-WR-CALDESC:Reservations managed by Connect
${eventLines.join("\n")}
END:VCALENDAR`;
}

function escapeICS(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;")
    .replace(/\n/g, "\\n");
}

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ propertyId: string }> }
) {
  try {
    const { propertyId } = await params;
    const supabase = await createClient();

    // 해당 숙소의 모든 예약 조회
    const { data: reservations, error } = await supabase
      .from("reservations")
      .select("id, summary, checkin, checkout")
      .eq("property_id", propertyId)
      .order("checkin", { ascending: true });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    const events: ICalEvent[] = (reservations || []).map((res) => ({
      uid: res.id,
      summary: res.summary || "Booking",
      dtstart: res.checkin,
      dtend: res.checkout,
    }));

    const ics = toICS(events);

    return new NextResponse(ics, {
      status: 200,
      headers: {
        "Content-Type": "text/calendar; charset=utf-8",
        "Content-Disposition": `attachment; filename="reservations.ics"`,
      },
    });
  } catch (err) {
    console.error("[iCal] Error:", err);
    return NextResponse.json(
      { error: "Failed to generate iCal" },
      { status: 500 }
    );
  }
}
