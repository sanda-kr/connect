"use client";

import Link from "next/link";
import { useActionState } from "react";
import { login, type AuthState } from "../actions";

export default function LoginPage() {
  const [state, formAction, pending] = useActionState<AuthState, FormData>(login, {});

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-6">
      <h1 className="mb-1 text-2xl font-bold">Connect</h1>
      <p className="mb-8 text-sm text-gray-500">민박 운영 매니저</p>

      <form action={formAction} className="flex flex-col gap-3">
        <input
          type="email"
          name="email"
          placeholder="이메일"
          autoComplete="email"
          required
          className="rounded-lg border border-gray-300 px-4 py-3 text-sm"
        />
        <input
          type="password"
          name="password"
          placeholder="비밀번호"
          autoComplete="current-password"
          required
          className="rounded-lg border border-gray-300 px-4 py-3 text-sm"
        />
        {state.error && <p className="text-sm text-red-600">{state.error}</p>}
        <button
          type="submit"
          disabled={pending}
          className="mt-2 rounded-lg bg-gray-900 py-3 text-sm font-semibold text-white disabled:opacity-50"
        >
          {pending ? "로그인 중…" : "로그인"}
        </button>
      </form>

      <p className="mt-6 text-center text-sm text-gray-500">
        계정이 없나요?{" "}
        <Link href="/signup" className="font-semibold text-gray-900 underline">
          가입하기
        </Link>
      </p>
    </main>
  );
}
