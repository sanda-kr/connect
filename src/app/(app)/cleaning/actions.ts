"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { offerToNextCleaner } from "@/lib/assignment";

export interface ReportResult {
  error?: string;
}

// 사진 업로드는 브라우저에서 스토리지로 직접 하고,
// 여기서는 업로드된 경로 기록 + 완료 처리만 한다.
export async function completeCleaning(
  taskId: string,
  note: string,
  paths: string[]
): Promise<ReportResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "로그인이 필요합니다." };

  if (paths.length > 0) {
    const { error } = await supabase.from("cleaning_photos").insert(
      paths.map((p) => ({ task_id: taskId, storage_path: p, uploaded_by: user.id }))
    );
    if (error) return { error: error.message };
  }

  const { error } = await supabase
    .from("cleaning_tasks")
    .update({
      status: "done",
      note: note.trim() || null,
      completed_at: new Date().toISOString(),
      completed_by: user.id,
    })
    .eq("id", taskId);
  if (error) return { error: error.message };

  revalidatePath("/", "layout");
  return {};
}

// 본인에게 온 대기 중인 요청만 찾는다. 없으면 이미 처리됐거나 남의 요청이다.
async function findMyPendingOffer(
  supabase: Awaited<ReturnType<typeof createClient>>,
  offerId: string,
  userId: string
) {
  const { data: offer } = await supabase
    .from("cleaning_offers")
    .select("id, task_id, cleaner_id, status, expires_at")
    .eq("id", offerId)
    .eq("cleaner_id", userId)
    .eq("status", "pending")
    .maybeSingle();

  return offer;
}

export async function acceptOffer(offerId: string): Promise<ReportResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "로그인이 필요합니다." };

  const offer = await findMyPendingOffer(supabase, offerId, user.id);
  if (!offer) return { error: "이미 처리되었거나 만료된 요청입니다." };
  if (new Date(offer.expires_at) < new Date()) {
    return { error: "응답 시간이 지난 요청입니다." };
  }

  const now = new Date().toISOString();
  const { error } = await supabase
    .from("cleaning_offers")
    .update({ status: "accepted", responded_at: now })
    .eq("id", offerId);
  if (error) return { error: error.message };

  await supabase
    .from("cleaning_tasks")
    .update({ assignment_state: "assigned", assigned_to: user.id })
    .eq("id", offer.task_id);

  revalidatePath("/", "layout");
  return {};
}

export async function declineOffer(offerId: string): Promise<ReportResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "로그인이 필요합니다." };

  const offer = await findMyPendingOffer(supabase, offerId, user.id);
  if (!offer) return { error: "이미 처리되었거나 만료된 요청입니다." };

  const { error } = await supabase
    .from("cleaning_offers")
    .update({ status: "declined", responded_at: new Date().toISOString() })
    .eq("id", offerId);
  if (error) return { error: error.message };

  // 다음 순위를 찾으려면 클리너 전체 목록을 읽어야 하는데,
  // profiles RLS상 staff는 본인 것만 조회된다. 그래서 이 단계만 admin 클라이언트를 쓴다.
  await offerToNextCleaner(createAdminClient(), offer.task_id);

  revalidatePath("/", "layout");
  return {};
}

export async function addPhotos(
  taskId: string,
  paths: string[]
): Promise<ReportResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "로그인이 필요합니다." };

  const { error } = await supabase.from("cleaning_photos").insert(
    paths.map((p) => ({ task_id: taskId, storage_path: p, uploaded_by: user.id }))
  );
  if (error) return { error: error.message };

  revalidatePath("/", "layout");
  return {};
}
