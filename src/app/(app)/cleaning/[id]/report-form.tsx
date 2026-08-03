"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { addPhotos, completeCleaning } from "../actions";

export default function ReportForm({
  taskId,
  mode,
}: {
  taskId: string;
  mode: "complete" | "add";
}) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    const files = formData.getAll("photos").filter((f): f is File => f instanceof File && f.size > 0);
    const note = String(formData.get("note") ?? "");

    if (files.length === 0) {
      setError("청소 사진을 1장 이상 올려주세요.");
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const supabase = createClient();
      const paths: string[] = [];
      for (const file of files) {
        const ext = file.name.split(".").pop() || "jpg";
        const path = `${taskId}/${crypto.randomUUID()}.${ext}`;
        const { error: upErr } = await supabase.storage
          .from("cleaning-photos")
          .upload(path, file);
        if (upErr) throw new Error(upErr.message);
        paths.push(path);
      }

      const result =
        mode === "complete"
          ? await completeCleaning(taskId, note, paths)
          : await addPhotos(taskId, paths);
      if (result.error) throw new Error(result.error);

      formRef.current?.reset();
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      ref={formRef}
      onSubmit={handleSubmit}
      className="rounded-lg bg-white p-4 shadow-sm"
    >
      <h2 className="mb-3 text-sm font-semibold text-gray-700">
        {mode === "complete" ? "청소 완료 보고" : "사진 추가"}
      </h2>
      <input
        type="file"
        name="photos"
        accept="image/*"
        multiple
        className="block w-full text-sm text-gray-600 file:mr-3 file:rounded-lg file:border-0 file:bg-gray-100 file:px-3 file:py-2 file:text-sm file:font-medium"
      />
      {mode === "complete" && (
        <textarea
          name="note"
          placeholder="메모 (선택) — 예: 수건 재고 부족, 침대 시트 교체함"
          rows={2}
          className="mt-3 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
        />
      )}
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
      <button
        type="submit"
        disabled={busy}
        className="mt-3 w-full rounded-lg bg-gray-900 py-3 text-sm font-semibold text-white disabled:opacity-50"
      >
        {busy
          ? "업로드 중…"
          : mode === "complete"
            ? "✅ 청소 완료 보고"
            : "사진 올리기"}
      </button>
    </form>
  );
}
