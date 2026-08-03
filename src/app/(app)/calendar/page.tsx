import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import {
  PLATFORM_BORDER_COLORS,
  PLATFORM_COLORS,
  PLATFORM_LABELS,
  todayKST,
  type Platform,
  type Reservation,
} from "@/lib/types";

type ResRow = Reservation & { properties: { name: string } | null };
interface TaskCell {
  due_date: string;
  status: "pending" | "done";
}

function ymShift(y: number, m: number, delta: number): string {
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export default async function CalendarPage({
  searchParams,
}: {
  searchParams: Promise<{ ym?: string; property?: string }>;
}) {
  const { ym: ymParam, property: propertyId } = await searchParams;
  const today = todayKST();
  const ym = /^\d{4}-\d{2}$/.test(ymParam ?? "") ? ymParam! : today.slice(0, 7);
  const [y, m] = ym.split("-").map(Number);

  const daysInMonth = new Date(y, m, 0).getDate();
  const monthStart = `${ym}-01`;
  const monthEnd = `${ym}-${String(daysInMonth).padStart(2, "0")}`;

  const supabase = await createClient();
  let resQuery = supabase
    .from("reservations")
    .select("*, properties(name)")
    .lte("checkin", monthEnd)
    .gte("checkout", monthStart);
  let taskQuery = supabase
    .from("cleaning_tasks")
    .select("due_date, status")
    .gte("due_date", monthStart)
    .lte("due_date", monthEnd);
  if (propertyId) {
    resQuery = resQuery.eq("property_id", propertyId);
    taskQuery = taskQuery.eq("property_id", propertyId);
  }
  const [{ data: resData }, { data: taskData }, { data: propData }] =
    await Promise.all([
      resQuery,
      taskQuery,
      supabase.from("properties").select("id, name").order("name"),
    ]);

  // 같은 숙소를 여러 피드로 받으면(에어비앤비 직접 + Hostex 등) 같은 예약이 중복으로 온다.
  // 같은 숙소에 체크인·체크아웃이 완전히 같은 예약은 물리적으로 하나뿐이므로 하나만 남긴다.
  const seen = new Set<string>();
  const reservations = ((resData ?? []) as ResRow[]).filter((r) => {
    const key = `${r.property_id}|${r.checkin}|${r.checkout}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const tasks = (taskData ?? []) as TaskCell[];
  const properties = propData ?? [];
  const multiProperty = !propertyId && properties.length > 1;

  const startWeekday = new Date(y, m - 1, 1).getDay();
  const cells: (string | null)[] = [
    ...Array.from({ length: startWeekday }, () => null),
    ...Array.from(
      { length: daysInMonth },
      (_, i) => `${ym}-${String(i + 1).padStart(2, "0")}`
    ),
  ];

  const usedPlatforms = [...new Set(reservations.map((r) => r.platform))];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold">
          {y}년 {m}월
        </h1>
        <div className="flex gap-1">
          <MonthLink ym={ymShift(y, m, -1)} propertyId={propertyId} label="‹ 이전" />
          <MonthLink ym={today.slice(0, 7)} propertyId={propertyId} label="오늘" />
          <MonthLink ym={ymShift(y, m, 1)} propertyId={propertyId} label="다음 ›" />
        </div>
      </div>

      {properties.length > 1 && (
        <div className="flex flex-wrap gap-1.5">
          <FilterChip href={`/calendar?ym=${ym}`} active={!propertyId} label="전체" />
          {properties.map((p) => (
            <FilterChip
              key={p.id}
              href={`/calendar?ym=${ym}&property=${p.id}`}
              active={propertyId === p.id}
              label={p.name}
            />
          ))}
        </div>
      )}

      <div className="overflow-hidden rounded-lg border border-gray-200 bg-gray-200">
        <div className="grid grid-cols-7 gap-px">
          {["일", "월", "화", "수", "목", "금", "토"].map((w, i) => (
            <div
              key={w}
              className={`bg-white py-2 text-center text-sm font-semibold ${
                i === 0 ? "text-red-500" : i === 6 ? "text-blue-500" : "text-gray-600"
              }`}
            >
              {w}
            </div>
          ))}
          {cells.map((date, i) =>
            date === null ? (
              <div key={`empty-${i}`} className="min-h-24 bg-white" />
            ) : (
              <DayCell
                key={date}
                date={date}
                isToday={date === today}
                resIn={reservations.filter((r) => r.checkin === date)}
                resOut={reservations.filter((r) => r.checkout === date)}
                resStay={reservations.filter(
                  (r) => r.checkin < date && date < r.checkout
                )}
                tasks={tasks.filter((t) => t.due_date === date)}
                multiProperty={multiProperty}
              />
            )
          )}
        </div>
      </div>

      {usedPlatforms.length > 0 && (
        <div className="flex flex-wrap gap-x-3 gap-y-1.5 text-xs text-gray-600">
          {usedPlatforms.map((p) => (
            <span key={p} className="flex items-center gap-1">
              <span className={`h-2.5 w-2.5 rounded-full ${PLATFORM_COLORS[p as Platform]}`} />
              {PLATFORM_LABELS[p as Platform]}
            </span>
          ))}
          <span className="flex items-center gap-1">↓ 체크인 · ↑ 체크아웃 · ▬ 투숙</span>
          <span className="flex items-center gap-1">🧹 청소 예정 · ✔️ 청소 완료</span>
        </div>
      )}
    </div>
  );
}

function MonthLink({
  ym,
  propertyId,
  label,
}: {
  ym: string;
  propertyId?: string;
  label: string;
}) {
  const href = propertyId
    ? `/calendar?ym=${ym}&property=${propertyId}`
    : `/calendar?ym=${ym}`;
  return (
    <Link
      href={href}
      className="rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-xs font-medium text-gray-700"
    >
      {label}
    </Link>
  );
}

function FilterChip({
  href,
  active,
  label,
}: {
  href: string;
  active: boolean;
  label: string;
}) {
  return (
    <Link
      href={href}
      className={`rounded-full px-3 py-1 text-xs font-medium ${
        active
          ? "bg-gray-900 text-white"
          : "border border-gray-300 bg-white text-gray-600"
      }`}
    >
      {label}
    </Link>
  );
}

function DayCell({
  date,
  isToday,
  resIn,
  resOut,
  resStay,
  tasks,
  multiProperty,
}: {
  date: string;
  isToday: boolean;
  resIn: ResRow[];
  resOut: ResRow[];
  resStay: ResRow[];
  tasks: TaskCell[];
  multiProperty: boolean;
}) {
  const day = Number(date.slice(8));
  // 주말은 날짜 숫자에 색을 넣어 한눈에 구분되게 한다
  const weekday = new Date(`${date}T00:00:00`).getDay();
  const dayColor =
    weekday === 0 ? "text-red-500" : weekday === 6 ? "text-blue-500" : "text-gray-700";
  const chipText = (r: ResRow, fallback: string) =>
    multiProperty ? (r.properties?.name ?? "?").slice(0, 3) : fallback;

  return (
    <div
      className={`flex min-h-24 flex-col gap-1 p-1.5 ${
        isToday ? "bg-amber-50" : "bg-white"
      }`}
    >
      <span
        className={`self-start rounded-full px-1.5 text-sm font-semibold leading-5 ${
          isToday ? "bg-gray-900 text-white" : dayColor
        }`}
      >
        {day}
      </span>
      {resOut.map((r) => (
        <span
          key={`out-${r.id}`}
          className={`truncate rounded border px-1 text-[11px] font-medium leading-4 ${PLATFORM_BORDER_COLORS[r.platform]} bg-white text-gray-700`}
        >
          ↑{chipText(r, "OUT")}
        </span>
      ))}
      {resIn.map((r) => (
        <span
          key={`in-${r.id}`}
          className={`truncate rounded px-1 text-[11px] font-medium leading-4 text-white ${PLATFORM_COLORS[r.platform]}`}
        >
          ↓{chipText(r, "IN")}
        </span>
      ))}
      {resStay.length > 0 && (
        // 점 대신 가로 막대로 채워 "이 날은 투숙 중"이 멀리서도 보이게 한다
        <span className="flex gap-0.5">
          {resStay.map((r) => (
            <span
              key={`stay-${r.id}`}
              className={`h-2 flex-1 rounded-full ${PLATFORM_COLORS[r.platform]}`}
            />
          ))}
        </span>
      )}
      {tasks.length > 0 && (
        <span className="text-sm leading-4">
          {tasks.some((t) => t.status === "pending") ? "🧹" : "✔️"}
        </span>
      )}
    </div>
  );
}
