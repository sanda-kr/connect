"use client";

import { useActionState } from "react";
import { runSync, type SyncState } from "./actions";

export default function SyncButton() {
  const [state, formAction, pending] = useActionState<SyncState | null, FormData>(
    () => runSync(),
    null
  );

  return (
    <div>
      <form action={formAction}>
        <button
          type="submit"
          disabled={pending}
          className="rounded-lg bg-gray-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
        >
          {pending ? "동기화 중…" : "🔄 지금 동기화"}
        </button>
      </form>
      {state?.message && (
        <p className="mt-2 text-xs text-gray-600">{state.message}</p>
      )}
      {state?.errors.map((err) => (
        <p key={err} className="mt-1 text-xs text-red-600">
          ⚠ {err}
        </p>
      ))}
    </div>
  );
}
