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

  const reservations = (resData ?? []) as ResRow[];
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
              className={`bg-white py-1.5 text-center text-xs font-semibold ${
                i === 0 ? "text-red-500" : "text-gray-600"
              }`}
            >
              {w}
            </div>
          ))}
          {cells.map((date, i) =>
            date === null ? (
              <div key={`empty-${i}`} className="min-h-16 bg-white" />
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
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-gray-600">
          {usedPlatforms.map((p) => (
            <span key={p} className="flex items-center gap-1">
              <span className={`h-2 w-2 rounded-full ${PLATFORM_COLORS[p as Platform]}`} />
              {PLATFORM_LABELS[p as Platform]}
            </span>
          ))}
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
  const chipText = (r: ResRow, fallback: string) =>
    multiProperty ? (r.properties?.name ?? "?").slice(0, 2) : fallback;

  return (
    <div className="flex min-h-16 flex-col gap-0.5 bg-white p-0.5">
      <span
        className={`self-start rounded-full px-1 text-[11px] leading-4 ${
          isToday ? "bg-gray-900 font-bold text-white" : "text-gray-600"
        }`}
      >
        {day}
      </span>
      {resOut.map((r) => (
        <span
          key={`out-${r.id}`}
          className={`truncate rounded border px-0.5 text-[9px] leading-3.5 ${PLATFORM_BORDER_COLORS[r.platform]} bg-white text-gray-700`}
        >
          ↑{chipText(r, "OUT")}
        </span>
      ))}
      {resIn.map((r) => (
        <span
          key={`in-${r.id}`}
          className={`truncate rounded px-0.5 text-[9px] leading-3.5 text-white ${PLATFORM_COLORS[r.platform]}`}
        >
          ↓{chipText(r, "IN")}
        </span>
      ))}
      {resStay.length > 0 && (
        <span className="flex flex-wrap gap-0.5 px-0.5">
          {resStay.map((r) => (
            <span
              key={`stay-${r.id}`}
              className={`h-1.5 w-1.5 rounded-full ${PLATFORM_COLORS[r.platform]}`}
            />
          ))}
        </span>
      )}
      {tasks.length > 0 && (
        <span className="text-[10px] leading-3.5">
          {tasks.some((t) => t.status === "pending") ? "🧹" : "✔️"}
        </span>
      )}
    </div>
  );
}
