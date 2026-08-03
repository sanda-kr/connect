"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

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
