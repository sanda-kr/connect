import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import {
  formatKoreanDate,
  PLATFORM_LABELS,
  shortDate,
  type CleaningPhoto,
  type CleaningTask,
  type Platform,
} from "@/lib/types";
import ReportForm from "./report-form";

type TaskDetail = CleaningTask & {
  properties: { name: string; address: string | null } | null;
  reservations: {
    platform: Platform;
    checkin: string;
    checkout: string;
  } | null;
  cleaning_photos: CleaningPhoto[];
  completed_profile: { name: string | null } | null;
};

function formatKSTTime(ts: string): string {
  return new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(ts));
}

export default async function CleaningDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const supabase = await createClient();

  const { data } = await supabase
    .from("cleaning_tasks")
    .select(
      "*, properties(name, address), reservations(platform, checkin, checkout), cleaning_photos(*), completed_profile:profiles!cleaning_tasks_completed_by_fkey(name)"
    )
    .eq("id", id)
    .single();
  if (!data) notFound();
  const task = data as unknown as TaskDetail;

  const photos = task.cleaning_photos ?? [];
  let signedUrls: string[] = [];
  if (photos.length > 0) {
    const { data: signed } = await supabase.storage
      .from("cleaning-photos")
      .createSignedUrls(
        photos.map((p) => p.storage_path),
        3600
      );
    signedUrls = (signed ?? [])
      .map((s) => s.signedUrl)
      .filter((u): u is string => Boolean(u));
  }

  return (
    <div className="flex flex-col gap-4">
      <Link href="/cleaning" className="text-sm text-gray-500">
        ‹ 청소 목록
      </Link>

      <div className="rounded-lg bg-white p-4 shadow-sm">
        <div className="flex items-center justify-between">
          <h1 className="text-lg font-bold">{task.properties?.name}</h1>
          <span
            className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
              task.status === "done"
                ? "bg-emerald-100 text-emerald-700"
                : "bg-amber-100 text-amber-700"
            }`}
          >
            {task.status === "done" ? "완료" : "예정"}
          </span>
        </div>
        {task.properties?.address && (
          <p className="mt-0.5 text-xs text-gray-500">{task.properties.address}</p>
        )}
        <dl className="mt-3 flex flex-col gap-1 text-sm">
          <div className="flex gap-2">
            <dt className="w-16 shrink-0 text-gray-500">청소일</dt>
            <dd className="font-medium">{formatKoreanDate(task.due_date)}</dd>
          </div>
          {task.reservations && (
            <div className="flex gap-2">
              <dt className="w-16 shrink-0 text-gray-500">투숙</dt>
              <dd>
                {PLATFORM_LABELS[task.reservations.platform]} ·{" "}
                {shortDate(task.reservations.checkin)}~
                {shortDate(task.reservations.checkout)}
              </dd>
            </div>
          )}
          {task.status === "done" && task.completed_at && (
            <div className="flex gap-2">
              <dt className="w-16 shrink-0 text-gray-500">완료</dt>
              <dd>
                {formatKSTTime(task.completed_at)}
                {task.completed_profile?.name && ` · ${task.completed_profile.name}`}
              </dd>
            </div>
          )}
          {task.note && (
            <div className="flex gap-2">
              <dt className="w-16 shrink-0 text-gray-500">메모</dt>
              <dd className="whitespace-pre-wrap">{task.note}</dd>
            </div>
          )}
        </dl>
      </div>

      {signedUrls.length > 0 && (
        <div>
          <h2 className="mb-2 text-sm font-semibold text-gray-700">
            보고 사진 ({signedUrls.length})
          </h2>
          <div className="grid grid-cols-3 gap-1.5">
            {signedUrls.map((url) => (
              <a key={url} href={url} target="_blank" rel="noreferrer">
                {/* 서명 URL은 프로젝트마다 도메인이 달라 next/image 대신 img 사용 */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={url}
                  alt="청소 보고 사진"
                  className="aspect-square w-full rounded-lg object-cover"
                />
              </a>
            ))}
          </div>
        </div>
      )}

      <ReportForm
        taskId={task.id}
        mode={task.status === "pending" ? "complete" : "add"}
      />
    </div>
  );
}
