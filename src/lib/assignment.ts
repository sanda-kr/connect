import type { SupabaseClient } from "@supabase/supabase-js";
import { sendEmail } from "@/lib/email";
import { formatKoreanDate } from "@/lib/types";

interface CleanerRow {
  id: string;
  email: string;
  name: string | null;
  cleaner_priority: number;
}

function appUrl() {
  return process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
}

async function notifyCleaner(cleaner: CleanerRow, dueDate: string, hours: number) {
  await sendEmail({
    to: cleaner.email,
    subject: `[Connect] ${formatKoreanDate(dueDate)} 청소 요청`,
    text: [
      `${cleaner.name ?? "클리너"}님,`,
      "",
      `${formatKoreanDate(dueDate)} 청소가 가능하신지 확인 부탁드립니다.`,
      `${hours}시간 안에 응답이 없으면 다음 순위 분께 자동으로 넘어갑니다.`,
      "",
      `${appUrl()}/cleaning`,
    ].join("\n"),
  });
}

/**
 * 해당 태스크를 아직 제안받지 않은 클리너 중 가장 높은 순위에게 요청을 보낸다.
 * 남은 후보가 없으면 미배정으로 두고 false를 반환한다.
 */
export async function offerToNextCleaner(
  supabase: SupabaseClient,
  taskId: string
): Promise<boolean> {
  const { data: task } = await supabase
    .from("cleaning_tasks")
    .select("id, due_date, status, property_id, properties(offer_timeout_hours)")
    .eq("id", taskId)
    .single();

  // 이미 완료된 청소는 더 이상 배정하지 않는다.
  if (!task || task.status !== "pending") return false;

  const property = task.properties as unknown as {
    offer_timeout_hours: number;
  } | null;
  const timeoutHours = property?.offer_timeout_hours ?? 3;

  const { data: offered } = await supabase
    .from("cleaning_offers")
    .select("cleaner_id")
    .eq("task_id", taskId);
  const offeredIds = new Set((offered ?? []).map((o) => o.cleaner_id));

  const { data: cleaners } = await supabase
    .from("profiles")
    .select("id, email, name, cleaner_priority")
    .not("cleaner_priority", "is", null)
    .order("cleaner_priority", { ascending: true });

  const next = ((cleaners ?? []) as CleanerRow[]).find(
    (c) => !offeredIds.has(c.id)
  );

  if (!next) {
    // 전원이 거절했거나 응답하지 않았다. 사장님이 직접 배정하도록 남긴다.
    await supabase
      .from("cleaning_tasks")
      .update({ assignment_state: "unassigned" })
      .eq("id", taskId);
    return false;
  }

  const expiresAt = new Date(Date.now() + timeoutHours * 3600 * 1000);
  const { error } = await supabase.from("cleaning_offers").insert({
    task_id: taskId,
    cleaner_id: next.id,
    priority: next.cleaner_priority,
    expires_at: expiresAt.toISOString(),
  });
  if (error) throw new Error(error.message);

  await supabase
    .from("cleaning_tasks")
    .update({ assignment_state: "offering" })
    .eq("id", taskId);

  await notifyCleaner(next, task.due_date, timeoutHours);
  return true;
}

/**
 * 제한 시간이 지난 요청을 만료 처리하고 다음 순위로 넘긴다.
 * 크론과 화면 조회 양쪽에서 호출된다.
 */
export async function expireOverdueOffers(supabase: SupabaseClient): Promise<number> {
  const { data: overdue } = await supabase
    .from("cleaning_offers")
    .select("id, task_id")
    .eq("status", "pending")
    .lt("expires_at", new Date().toISOString());

  if (!overdue || overdue.length === 0) return 0;

  await supabase
    .from("cleaning_offers")
    .update({ status: "expired", responded_at: new Date().toISOString() })
    .in(
      "id",
      overdue.map((o) => o.id)
    );

  for (const offer of overdue) {
    await offerToNextCleaner(supabase, offer.task_id);
  }
  return overdue.length;
}

/**
 * 아직 한 번도 요청이 나가지 않은 청소 태스크에 대해 배정을 시작한다.
 * (전원 거절로 미배정이 된 태스크는 요청 이력이 있으므로 여기서 걸러진다.)
 */
export async function startPendingAssignments(
  supabase: SupabaseClient
): Promise<number> {
  const { data: tasks } = await supabase
    .from("cleaning_tasks")
    .select("id, cleaning_offers(id)")
    .eq("status", "pending")
    .eq("assignment_state", "unassigned");

  const fresh = (tasks ?? []).filter(
    (t) => ((t.cleaning_offers as unknown as unknown[]) ?? []).length === 0
  );

  let started = 0;
  for (const task of fresh) {
    if (await offerToNextCleaner(supabase, task.id)) started += 1;
  }
  return started;
}
