import { createClient } from "@/lib/supabase/server";
import {
  PLATFORM_COLORS,
  PLATFORM_LABELS,
  type IcalFeed,
  type Platform,
  type Property,
} from "@/lib/types";
import SyncButton from "../sync-button";
import { addFeed, addProperty, deleteFeed, deleteProperty } from "./actions";
import ConfirmButton from "./confirm-button";

type PropertyRow = Property & { ical_feeds: IcalFeed[] };

function formatKSTTime(ts: string): string {
  return new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(ts));
}

export default async function PropertiesPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user!.id)
    .single();

  if (profile?.role !== "owner") {
    return (
      <p className="rounded-lg bg-white px-3 py-6 text-center text-sm text-gray-400 shadow-sm">
        숙소 관리는 사장님만 접근할 수 있습니다.
      </p>
    );
  }

  const { data } = await supabase
    .from("properties")
    .select("*, ical_feeds(*)")
    .order("created_at");
  const properties = (data ?? []) as PropertyRow[];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start justify-between">
        <h1 className="text-xl font-bold">숙소 관리</h1>
        <SyncButton />
      </div>

      <p className="text-xs text-gray-500">
        각 플랫폼 호스트/파트너 페이지의 &ldquo;달력 내보내기(iCal)&rdquo; 메뉴에서
        주소를 복사해 등록하세요. 등록 후 동기화하면 예약과 청소 일정이 자동으로
        만들어집니다.
      </p>

      {properties.map((p) => (
        <div key={p.id} className="rounded-lg bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">{p.name}</h2>
            <form action={deleteProperty}>
              <input type="hidden" name="id" value={p.id} />
              <ConfirmButton
                message={`'${p.name}' 숙소와 관련 예약·청소 기록이 모두 삭제됩니다. 삭제할까요?`}
                className="text-xs text-red-500 underline"
              >
                숙소 삭제
              </ConfirmButton>
            </form>
          </div>
          {p.address && <p className="mt-0.5 text-xs text-gray-500">{p.address}</p>}
          {p.memo && <p className="mt-0.5 text-xs text-gray-400">{p.memo}</p>}

          <div className="mt-3 flex flex-col gap-1.5">
            {p.ical_feeds.map((f) => (
              <div
                key={f.id}
                className="flex items-center gap-2 rounded-lg bg-gray-50 px-3 py-2"
              >
                <span
                  className={`h-2.5 w-2.5 shrink-0 rounded-full ${PLATFORM_COLORS[f.platform]}`}
                />
                <div className="min-w-0">
                  <p className="text-sm font-medium">
                    {PLATFORM_LABELS[f.platform]}
                  </p>
                  <p className="truncate text-[11px] text-gray-400">{f.url}</p>
                </div>
                <span className="ml-auto shrink-0 text-[11px] text-gray-400">
                  {f.last_synced_at
                    ? `동기화 ${formatKSTTime(f.last_synced_at)}`
                    : "동기화 전"}
                </span>
                <form action={deleteFeed} className="shrink-0">
                  <input type="hidden" name="id" value={f.id} />
                  <ConfirmButton
                    message={`${PLATFORM_LABELS[f.platform]} 연동을 삭제할까요?`}
                    className="text-xs text-red-500"
                  >
                    ✕
                  </ConfirmButton>
                </form>
              </div>
            ))}
          </div>

          <form action={addFeed} className="mt-2 flex gap-1.5">
            <input type="hidden" name="property_id" value={p.id} />
            <select
              name="platform"
              required
              className="rounded-lg border border-gray-300 px-2 py-2 text-sm"
            >
              {(Object.keys(PLATFORM_LABELS) as Platform[]).map((key) => (
                <option key={key} value={key}>
                  {PLATFORM_LABELS[key]}
                </option>
              ))}
            </select>
            <input
              type="url"
              name="url"
              placeholder="iCal 주소 (https://…)"
              required
              className="min-w-0 flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm"
            />
            <button className="shrink-0 rounded-lg bg-gray-100 px-3 py-2 text-sm font-medium">
              추가
            </button>
          </form>
        </div>
      ))}

      <form action={addProperty} className="rounded-lg bg-white p-4 shadow-sm">
        <h2 className="mb-3 text-sm font-semibold text-gray-700">새 숙소 추가</h2>
        <div className="flex flex-col gap-2">
          <input
            type="text"
            name="name"
            placeholder="숙소 이름 (예: 성수 201호)"
            required
            className="rounded-lg border border-gray-300 px-3 py-2 text-sm"
          />
          <input
            type="text"
            name="address"
            placeholder="주소 (선택)"
            className="rounded-lg border border-gray-300 px-3 py-2 text-sm"
          />
          <input
            type="text"
            name="memo"
            placeholder="메모 (선택) — 비밀번호, 주의사항 등"
            className="rounded-lg border border-gray-300 px-3 py-2 text-sm"
          />
          <button className="rounded-lg bg-gray-900 py-2.5 text-sm font-semibold text-white">
            숙소 추가
          </button>
        </div>
      </form>
    </div>
  );
}
