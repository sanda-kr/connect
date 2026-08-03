import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import {
  formatKoreanDate,
  PLATFORM_COLORS,
  shortDate,
  todayKST,
  type CleaningTask,
  type Platform,
} from "@/lib/types";

type TaskRow = CleaningTask & {
  properties: { name: string } | null;
  reservations: { platform: Platform; checkin: string; checkout: string } | null;
  cleaning_photos: { count: number }[];
};

export default async function CleaningPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const { tab: tabParam } = await searchParams;
  const tab = tabParam === "done" ? "done" : "pending";
  const today = todayKST();

  const supabase = await createClient();
  let query = supabase
    .from("cleaning_tasks")
    .select(
      "*, properties(name), reservations(platform, checkin, checkout), cleaning_photos(count)"
    )
    .eq("status", tab);
  query =
    tab === "pending"
      ? query.order("due_date", { ascending: true })
      : query.order("completed_at", { ascending: false });
  const { data } = await query;
  const tasks = (data ?? []) as TaskRow[];

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-bold">청소</h1>

      <div className="flex gap-1.5">
        <Tab href="/cleaning" active={tab === "pending"} label="예정" />
        <Tab href="/cleaning?tab=done" active={tab === "done"} label="완료" />
      </div>

      {tasks.length === 0 ? (
        <p className="rounded-lg bg-white px-3 py-6 text-center text-sm text-gray-400 shadow-sm">
          {tab === "pending" ? "예정된 청소가 없습니다." : "완료된 청소가 없습니다."}
        </p>
      ) : (
        <div className="flex flex-col gap-1.5">
          {tasks.map((t) => (
            <Link
              key={t.id}
              href={`/cleaning/${t.id}`}
              className="flex items-center gap-2 rounded-lg bg-white px-3 py-3 shadow-sm"
            >
              {t.reservations && (
                <span
                  className={`h-2.5 w-2.5 shrink-0 rounded-full ${PLATFORM_COLORS[t.reservations.platform]}`}
                />
              )}
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">
                  {t.properties?.name}
                </p>
                <p className="text-xs text-gray-500">
                  {formatKoreanDate(t.due_date)}
                  {t.reservations &&
                    ` · 투숙 ${shortDate(t.reservations.checkin)}~${shortDate(t.reservations.checkout)}`}
                </p>
              </div>
              {tab === "pending" && t.due_date < today && (
                <span className="rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-semibold text-red-600">
                  밀림
                </span>
              )}
              <span className="ml-auto shrink-0 text-xs text-gray-400">
                {tab === "done"
                  ? `📷 ${t.cleaning_photos?.[0]?.count ?? 0}`
                  : "›"}
              </span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

function Tab({ href, active, label }: { href: string; active: boolean; label: string }) {
  return (
    <Link
      href={href}
      className={`rounded-full px-4 py-1.5 text-sm font-medium ${
        active
          ? "bg-gray-900 text-white"
          : "border border-gray-300 bg-white text-gray-600"
      }`}
    >
      {label}
    </Link>
  );
}
