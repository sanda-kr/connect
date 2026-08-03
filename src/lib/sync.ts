import ical from "node-ical";
import type { SupabaseClient } from "@supabase/supabase-js";
import { PLATFORM_LABELS, todayKST, type IcalFeed, type Platform } from "@/lib/types";

// OTA iCal에는 예약 외에 "막아둔 날짜" 이벤트도 들어온다.
// (예: Airbnb "Not available", 부킹닷컴 "CLOSED - Not available")
// 이런 건 예약이 아니므로 제외한다.
const BLOCKED_RE = /not available|blocked|closed|unavailable/i;

interface ParsedEvent {
  uid: string;
  summary: string;
  checkin: string;
  checkout: string;
}

export interface SyncResult {
  feedCount: number;
  reservationCount: number;
  errors: string[];
}

// 종일(DATE) 이벤트는 node-ical이 서버 로컬 자정으로 파싱하므로 로컬 값 그대로,
// 시각이 있는(DATE-TIME) 이벤트는 한국 시간 기준 날짜로 변환한다.
function toDateStr(d: Date, dateOnly: boolean): string {
  if (dateOnly) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(d);
}

async function fetchAndParse(url: string): Promise<ParsedEvent[]> {
  const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const events = ical.sync.parseICS(await res.text());

  const parsed: ParsedEvent[] = [];
  for (const ev of Object.values(events)) {
    if (!ev || ev.type !== "VEVENT" || !ev.uid || !ev.start) continue;
    const summary = String(ev.summary ?? "");
    if (BLOCKED_RE.test(summary)) continue;

    const dateOnly = ev.datetype === "date";
    const checkin = toDateStr(ev.start, dateOnly);
    const checkout = toDateStr(ev.end ?? ev.start, dateOnly);
    // 숙박이 아닌 하루짜리 마커 이벤트는 건너뜀
    if (checkout <= checkin) continue;

    parsed.push({ uid: ev.uid, summary, checkin, checkout });
  }
  return parsed;
}

async function syncFeed(
  supabase: SupabaseClient,
  feed: IcalFeed,
  today: string
): Promise<number> {
  const parsed = await fetchAndParse(feed.url);

  // 1) 예약 upsert (feed_id + uid 기준)
  if (parsed.length > 0) {
    const { error } = await supabase.from("reservations").upsert(
      parsed.map((e) => ({
        property_id: feed.property_id,
        feed_id: feed.id,
        platform: feed.platform,
        uid: e.uid,
        summary: e.summary,
        checkin: e.checkin,
        checkout: e.checkout,
      })),
      { onConflict: "feed_id,uid" }
    );
    if (error) throw new Error(error.message);
  }

  // 2) 피드에서 사라진 미래 예약은 취소로 보고 삭제 (과거 기록은 보존)
  const { data: existing, error: exErr } = await supabase
    .from("reservations")
    .select("id, uid, checkin")
    .eq("feed_id", feed.id);
  if (exErr) throw new Error(exErr.message);

  const currentUids = new Set(parsed.map((e) => e.uid));
  // 파싱 결과가 0건이면 플랫폼이 빈 캘린더를 준 장애 상황일 수 있으므로,
  // 실제 취소와 구분되지 않는다. 이때는 삭제하지 않고 넘어간다.
  const staleIds =
    parsed.length === 0
      ? []
      : (existing ?? [])
          .filter((r) => !currentUids.has(r.uid) && r.checkin >= today)
          .map((r) => r.id);

  if (staleIds.length > 0) {
    // 아직 안 한 청소만 지운다. 완료된 청소 기록은 FK(set null)로 남는다.
    await supabase
      .from("cleaning_tasks")
      .delete()
      .in("reservation_id", staleIds)
      .eq("status", "pending");
    await supabase.from("reservations").delete().in("id", staleIds);
  }

  // 3) 체크아웃 날짜마다 청소 태스크 생성/갱신
  const { data: resRows, error: resErr } = await supabase
    .from("reservations")
    .select("id, property_id, checkout")
    .eq("feed_id", feed.id);
  if (resErr) throw new Error(resErr.message);

  const resIds = (resRows ?? []).map((r) => r.id);
  const taskByRes = new Map<string, { id: string; due_date: string; status: string }>();
  if (resIds.length > 0) {
    const { data: tasks } = await supabase
      .from("cleaning_tasks")
      .select("id, reservation_id, due_date, status")
      .in("reservation_id", resIds);
    for (const t of tasks ?? []) taskByRes.set(t.reservation_id, t);
  }

  // 같은 예약이 여러 피드로 들어올 수 있다 (예: 에어비앤비 직접 피드 + Hostex 피드).
  // 예약 행은 피드별로 남기되, 청소는 숙소·날짜당 한 건만 만든다.
  const upcoming = (resRows ?? []).filter((r) => r.checkout >= today);
  const takenDays = new Set<string>();
  if (upcoming.length > 0) {
    const { data: sameDay } = await supabase
      .from("cleaning_tasks")
      .select("due_date")
      .eq("property_id", feed.property_id)
      .in("due_date", [...new Set(upcoming.map((r) => r.checkout))]);
    for (const t of sameDay ?? []) takenDays.add(t.due_date);
  }

  const toInsert: { property_id: string; reservation_id: string; due_date: string }[] = [];
  for (const r of resRows ?? []) {
    const task = taskByRes.get(r.id);
    if (!task) {
      // 지난 체크아웃은 이미 청소했을 것이므로 오늘 이후 것만 새로 만든다
      if (r.checkout >= today && !takenDays.has(r.checkout)) {
        takenDays.add(r.checkout);
        toInsert.push({
          property_id: r.property_id,
          reservation_id: r.id,
          due_date: r.checkout,
        });
      }
    } else if (task.status === "pending" && task.due_date !== r.checkout) {
      // 예약 날짜가 바뀐 경우 청소일도 따라 이동
      await supabase
        .from("cleaning_tasks")
        .update({ due_date: r.checkout })
        .eq("id", task.id);
    }
  }
  if (toInsert.length > 0) {
    const { error } = await supabase.from("cleaning_tasks").insert(toInsert);
    if (error) throw new Error(error.message);
  }

  // 4) 동기화 시각 기록
  await supabase
    .from("ical_feeds")
    .update({ last_synced_at: new Date().toISOString() })
    .eq("id", feed.id);

  return parsed.length;
}

export async function syncAllFeeds(supabase: SupabaseClient): Promise<SyncResult> {
  const { data: feeds, error } = await supabase
    .from("ical_feeds")
    .select("*, properties(name)");
  if (error) throw new Error(error.message);

  const today = todayKST();
  const result: SyncResult = { feedCount: 0, reservationCount: 0, errors: [] };

  for (const feed of (feeds ?? []) as (IcalFeed & { properties: { name: string } | null })[]) {
    try {
      result.reservationCount += await syncFeed(supabase, feed, today);
      result.feedCount += 1;
    } catch (e) {
      const label = PLATFORM_LABELS[feed.platform as Platform] ?? feed.platform;
      const msg = e instanceof Error ? e.message : String(e);
      result.errors.push(`${feed.properties?.name ?? "?"} · ${label}: ${msg}`);
    }
  }
  return result;
}
