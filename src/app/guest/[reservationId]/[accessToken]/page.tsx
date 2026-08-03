"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";

interface Message {
  id: string;
  sent_by: "guest" | "host" | "system";
  body: string;
  guest_name?: string;
  created_at: string;
}

interface Reservation {
  id: string;
  summary: string;
  checkin: string;
  checkout: string;
}

export default function GuestMessagePage() {
  const params = useParams();
  const reservationId = params.reservationId as string;
  const accessToken = params.accessToken as string;

  const [reservation, setReservation] = useState<Reservation | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    async function loadMessages() {
      try {
        const res = await fetch(
          `/api/guest/messages/${reservationId}?token=${accessToken}`
        );
        if (!res.ok) {
          setError("유효하지 않은 접근입니다.");
          return;
        }
        const data = await res.json();
        setReservation(data.reservation);
        setMessages(data.messages || []);
      } catch (err) {
        setError("메시지를 불러올 수 없습니다.");
      } finally {
        setLoading(false);
      }
    }
    loadMessages();
  }, [reservationId, accessToken]);

  async function handleSend() {
    if (!input.trim()) return;

    setSending(true);
    try {
      const res = await fetch("/api/guest/message", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reservationId,
          accessToken,
          body: input,
        }),
      });

      if (!res.ok) {
        setError("메시지 전송 실패");
        return;
      }

      setInput("");
      // 메시지 새로고침
      const msgRes = await fetch(
        `/api/guest/messages/${reservationId}?token=${accessToken}`
      );
      const msgData = await msgRes.json();
      setMessages(msgData.messages || []);
    } catch (err) {
      setError("메시지 전송에 실패했습니다.");
    } finally {
      setSending(false);
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-gradient-to-br from-blue-50 to-indigo-100">
        <div>로딩 중...</div>
      </div>
    );
  }

  if (error && !reservation) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-gradient-to-br from-blue-50 to-indigo-100">
        <div className="max-w-sm rounded-lg bg-white p-6 shadow-lg">
          <p className="text-center text-red-600">{error}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-dvh flex-col bg-gradient-to-br from-blue-50 to-indigo-100">
      {/* 헤더 */}
      <header className="border-b border-blue-200 bg-white shadow-sm">
        <div className="mx-auto max-w-2xl px-4 py-4">
          <h1 className="text-xl font-bold text-gray-900">Connect</h1>
          <p className="text-sm text-gray-500">숙소 호스트와 소통하세요</p>
        </div>
      </header>

      {/* 메인 */}
      <main className="mx-auto w-full max-w-2xl flex-1 flex flex-col px-4 py-6">
        {/* 예약 정보 */}
        {reservation && (
          <div className="mb-6 rounded-lg bg-white p-4 shadow-sm">
            <h2 className="font-semibold text-gray-900">{reservation.summary}</h2>
            <div className="mt-2 flex gap-4 text-sm text-gray-600">
              <div>
                <span className="font-medium">체크인:</span> {reservation.checkin}
              </div>
              <div>
                <span className="font-medium">체크아웃:</span> {reservation.checkout}
              </div>
            </div>
          </div>
        )}

        {/* 메시지 영역 */}
        <div className="mb-4 flex-1 space-y-3 overflow-y-auto rounded-lg bg-white p-4 shadow-sm">
          {messages.length === 0 ? (
            <div className="flex items-center justify-center py-12 text-gray-400">
              <p>아직 메시지가 없습니다. 호스트에게 문의를 남겨보세요!</p>
            </div>
          ) : (
            messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex ${msg.sent_by === "guest" ? "justify-end" : "justify-start"}`}
              >
                <div
                  className={`max-w-xs rounded-lg px-4 py-2 ${
                    msg.sent_by === "guest"
                      ? "bg-indigo-500 text-white"
                      : "bg-gray-200 text-gray-900"
                  }`}
                >
                  {msg.sent_by === "host" && (
                    <p className="text-xs font-semibold opacity-80">호스트</p>
                  )}
                  <p className="text-sm">{msg.body}</p>
                  <p
                    className={`mt-1 text-xs ${
                      msg.sent_by === "guest"
                        ? "opacity-70"
                        : "text-gray-600"
                    }`}
                  >
                    {new Date(msg.created_at).toLocaleString("ko-KR")}
                  </p>
                </div>
              </div>
            ))
          )}
        </div>

        {/* 입력 영역 */}
        <div className="flex gap-2">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleSend()}
            placeholder="메시지를 입력하세요..."
            disabled={sending}
            className="flex-1 rounded-lg border border-gray-300 px-4 py-3 text-sm focus:border-indigo-500 focus:outline-none disabled:bg-gray-100"
          />
          <button
            onClick={handleSend}
            disabled={sending || !input.trim()}
            className="rounded-lg bg-indigo-500 px-6 py-3 text-sm font-semibold text-white disabled:bg-gray-400 hover:bg-indigo-600"
          >
            {sending ? "전송 중..." : "전송"}
          </button>
        </div>

        {error && (
          <p className="mt-2 text-sm text-red-600">{error}</p>
        )}
      </main>

      {/* 푸터 */}
      <footer className="border-t border-gray-200 bg-white py-4 text-center text-xs text-gray-500">
        <p>© 2026 Connect. 안전한 플랫폼에서 문의하세요.</p>
      </footer>
    </div>
  );
}
