"use client";

import Link from "next/link";
import { useActionState } from "react";
import { signup, type AuthState } from "../actions";

export default function SignupPage() {
  const [state, formAction, pending] = useActionState<AuthState, FormData>(signup, {});

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-6">
      <h1 className="mb-1 text-2xl font-bold">가입하기</h1>
      <p className="mb-8 text-sm text-gray-500">
        첫 가입자는 사장님(관리자), 이후 가입자는 직원으로 등록됩니다.
      </p>

      <form action={formAction} className="flex flex-col gap-3">
        <input
          type="text"
          name="name"
          placeholder="이름"
          autoComplete="name"
          required
          className="rounded-lg border border-gray-300 px-4 py-3 text-sm"
        />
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
          placeholder="비밀번호 (6자 이상)"
          autoComplete="new-password"
          required
          minLength={6}
          className="rounded-lg border border-gray-300 px-4 py-3 text-sm"
        />
        {state.error && <p className="text-sm text-red-600">{state.error}</p>}
        {state.info && <p className="text-sm text-emerald-700">{state.info}</p>}
        <button
          type="submit"
          disabled={pending}
          className="mt-2 rounded-lg bg-gray-900 py-3 text-sm font-semibold text-white disabled:opacity-50"
        >
          {pending ? "가입 중…" : "가입"}
        </button>
      </form>

      <p className="mt-6 text-center text-sm text-gray-500">
        이미 계정이 있나요?{" "}
        <Link href="/login" className="font-semibold text-gray-900 underline">
          로그인
        </Link>
      </p>
    </main>
  );
}
