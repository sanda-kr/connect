import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  formatKoreanDate,
  PLATFORM_COLORS,
  shortDate,
  todayKST,
  type CleaningTask,
  type Platform,
} from "@/lib/types";
import OfferButtons from "./offer-buttons";
import { createAdminClient } from "@/lib/supabase/admin";
import { expireOverdueOffers, startPendingAssignments } from "@/lib/assignment";

// 크론에만 맡기면 배정이 시작되지 않아 청소가 계속 미배정으로 남는다.
// 화면을 열 때도 만료 처리와 배정 시작을 돌려서, 대기중인 청소는 곧바로 요청이 나가게 한다.
//
// 다음 순위를 고르려면 profiles 전체를 읽어야 하는데 staff는 본인 것만 조회된다.
// 그래서 admin 클라이언트를 우선 쓰고, service_role 키가 없으면 로그인 세션으로 대체한다
// (사장님 계정은 is_owner()로 전체 조회가 되므로 이 경우에도 배정이 시작된다).
async function ensureAssignments(fallback: SupabaseClient): Promise<number> {
  let client = fallback;
  try {
    client = createAdminClient();
  } catch {
    // service_role 키 미설정 — 아래에서 로그인 세션 권한으로 시도한다
  }

  try {
    await expireOverdueOffers(client);
    await startPendingAssignments(client);
    const { count } = await client
      .from("profiles")
      .select("id", { count: "exact", head: true })
      .not("cleaner_priority", "is", null);
    return count ?? 0;
  } catch (err) {
    console.warn("[배정] 자동 배정 건너뜀:", err instanceof Error ? err.message : err);
    return 0;
  }
}

type TaskRow = CleaningTask & {
  properties: { name: string } | null;
  reservations: { platform: Platform; checkin: string; checkout: string } | null;
  cleaning_photos: { count: number }[];
  assigned: { name: string | null } | null;
  completed_profile: { name: string | null } | null;
};

type OfferRow = {
  id: string;
  expires_at: string;
  cleaning_tasks: {
    due_date: string;
    properties: { name: string } | null;
  } | null;
};

// "2026-08-03T12:00:00Z" → "2시간 뒤 마감" (지났으면 null)
function remainingLabel(expiresAt: string): string | null {
  const diffMin = Math.floor((new Date(expiresAt).getTime() - Date.now()) / 60000);
  if (diffMin <= 0) return null;
  if (diffMin < 60) return `${diffMin}분 뒤 마감`;
  return `${Math.floor(diffMin / 60)}시간 뒤 마감`;
}

export default async function CleaningPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const { tab: tabParam } = await searchParams;
  const tab = tabParam === "done" ? "done" : "pending";
  const today = todayKST();

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const cleanerCount = await ensureAssignments(supabase);

  let query = supabase
    .from("cleaning_tasks")
    .select(
      "*, properties(name), reservations(platform, checkin, checkout), cleaning_photos(count), assigned:profiles!cleaning_tasks_assigned_to_fkey(name), completed_profile:profiles!cleaning_tasks_completed_by_fkey(name)"
    )
    .eq("status", tab);
  query =
    tab === "pending"
      ? query.order("due_date", { ascending: true })
      : query.order("completed_at", { ascending: false });
  const { data } = await query;
  const tasks = (data ?? []) as TaskRow[];

  // 내게 온 요청 중 아직 응답하지 않았고 마감이 남은 것만 보여준다.
  const { data: offerData } = user
    ? await supabase
        .from("cleaning_offers")
        .select("id, expires_at, cleaning_tasks(due_date, properties(name))")
        .eq("cleaner_id", user.id)
        .eq("status", "pending")
        .gt("expires_at", new Date().toISOString())
        .order("expires_at", { ascending: true })
    : { data: null };
  const offers = (offerData ?? []) as unknown as OfferRow[];

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-bold">청소</h1>

      {cleanerCount === 0 && tab === "pending" && tasks.length > 0 && (
        <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-3 text-sm text-amber-800">
          청소 순위가 지정된 직원이 없어 요청이 나가지 않습니다. 직원 계정의
          청소 순위를 1번부터 지정해 주세요.
        </p>
      )}

      {offers.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <h2 className="text-sm font-semibold text-gray-500">내게 온 요청</h2>
          {offers.map((o) => (
            <div
              key={o.id}
              className="flex flex-col gap-2 rounded-lg border border-gray-900 bg-white px-3 py-3 shadow-sm"
            >
              <div>
                <p className="text-sm font-medium">
                  {o.cleaning_tasks?.properties?.name}
                </p>
                <p className="text-xs text-gray-500">
                  {o.cleaning_tasks && formatKoreanDate(o.cleaning_tasks.due_date)}
                  {remainingLabel(o.expires_at) &&
                    ` · ${remainingLabel(o.expires_at)}`}
                </p>
              </div>
              <OfferButtons offerId={o.id} />
            </div>
          ))}
        </div>
      )}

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
                  {tab === "done" && t.completed_profile?.name
                    ? ` · ${t.completed_profile.name} 보고`
                    : t.reservations
                      ? ` · 투숙 ${shortDate(t.reservations.checkin)}~${shortDate(t.reservations.checkout)}`
                      : ""}
                </p>
              </div>
              {tab === "pending" && (
                <AssignmentBadge
                  state={t.assignment_state}
                  name={t.assigned?.name ?? null}
                />
              )}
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

function AssignmentBadge({
  state,
  name,
}: {
  state: CleaningTask["assignment_state"];
  name: string | null;
}) {
  if (state === "assigned") {
    return (
      <span className="shrink-0 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
        {name ?? "배정됨"}
      </span>
    );
  }
  if (state === "offering") {
    return (
      <span className="shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700">
        응답 대기
      </span>
    );
  }
  return (
    <span className="shrink-0 rounded bg-gray-200 px-1.5 py-0.5 text-[10px] font-semibold text-gray-600">
      미배정
    </span>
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
