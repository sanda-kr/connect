import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import {
  formatKoreanDate,
  PLATFORM_COLORS,
  PLATFORM_LABELS,
  shortDate,
  todayKST,
  type CleaningTask,
  type Reservation,
} from "@/lib/types";
import SyncButton from "./sync-button";

type ResRow = Reservation & {
  properties: { name: string } | null;
  guest_access_token?: string | null;
};
type TaskRow = CleaningTask & { properties: { name: string } | null };

export default async function DashboardPage() {
  const supabase = await createClient();
  const today = todayKST();

  const [{ data: checkins }, { data: checkouts }, { data: tasks }] =
    await Promise.all([
      supabase
        .from("reservations")
        .select("*, properties(name)")
        .eq("checkin", today),
      supabase
        .from("reservations")
        .select("*, properties(name)")
        .eq("checkout", today),
      supabase
        .from("cleaning_tasks")
        .select("*, properties(name)")
        .eq("status", "pending")
        .lte("due_date", today)
        .order("due_date"),
    ]);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-xl font-bold">오늘</h1>
          <p className="text-sm text-gray-500">{formatKoreanDate(today)}</p>
        </div>
        <SyncButton />
      </div>

      <Section title={`체크인 (${checkins?.length ?? 0})`} emptyText="오늘 체크인 없음">
        {(checkins as ResRow[] | null)?.map((r) => (
          <ReservationRow key={r.id} r={r} />
        ))}
      </Section>

      <Section title={`체크아웃 (${checkouts?.length ?? 0})`} emptyText="오늘 체크아웃 없음">
        {(checkouts as ResRow[] | null)?.map((r) => (
          <ReservationRow key={r.id} r={r} />
        ))}
      </Section>

      <Section title={`청소 할 일 (${tasks?.length ?? 0})`} emptyText="오늘 할 청소 없음 🎉">
        {(tasks as TaskRow[] | null)?.map((t) => (
          <Link
            key={t.id}
            href={`/cleaning/${t.id}`}
            className="flex items-center gap-2 rounded-lg bg-white px-3 py-2.5 shadow-sm"
          >
            <span>🧹</span>
            <span className="text-sm font-medium">{t.properties?.name}</span>
            {t.due_date < today && (
              <span className="rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-semibold text-red-600">
                {shortDate(t.due_date)} 밀림
              </span>
            )}
            <span className="ml-auto text-xs text-gray-400">보고하기 ›</span>
          </Link>
        ))}
      </Section>
    </div>
  );
}

function Section({
  title,
  emptyText,
  children,
}: {
  title: string;
  emptyText: string;
  children: React.ReactNode;
}) {
  const isEmpty =
    children == null || (Array.isArray(children) && children.length === 0);
  return (
    <section>
      <h2 className="mb-2 text-sm font-semibold text-gray-700">{title}</h2>
      {isEmpty ? (
        <p className="rounded-lg bg-white px-3 py-3 text-sm text-gray-400 shadow-sm">
          {emptyText}
        </p>
      ) : (
        <div className="flex flex-col gap-1.5">{children}</div>
      )}
    </section>
  );
}

function ReservationRow({ r }: { r: ResRow }) {
  const guestLink = r.guest_access_token
    ? `${process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"}/guest/${r.id}/${r.guest_access_token}`
    : null;

  return (
    <div className="rounded-lg bg-white p-3 shadow-sm">
      <div className="flex items-center gap-2">
        <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${PLATFORM_COLORS[r.platform]}`} />
        <span className="text-sm font-medium">{r.properties?.name}</span>
        <span className="ml-auto text-xs text-gray-500">
          {PLATFORM_LABELS[r.platform]} · {shortDate(r.checkin)}~{shortDate(r.checkout)}
        </span>
      </div>
      {guestLink ? (
        <p className="mt-2 text-xs text-slate-500 break-all">게스트 링크: {guestLink}</p>
      ) : null}
    </div>
  );
}
