// Resend REST API 직접 호출. SDK를 넣지 않은 건 의존성 하나를 아끼기 위함이고,
// 필요한 기능이 "메일 한 통 보내기"뿐이라 이 정도면 충분하다.
const RESEND_ENDPOINT = "https://api.resend.com/emails";

interface SendEmailParams {
  to: string;
  subject: string;
  text: string;
}

// 메일 발송은 부가 기능이므로 실패해도 배정 흐름을 막지 않는다.
// 대신 서버 로그에는 남겨서 설정 누락을 알 수 있게 한다.
export async function sendEmail({ to, subject, text }: SendEmailParams) {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.EMAIL_FROM?.trim();

  if (!apiKey || !from) {
    console.warn("[Email] RESEND_API_KEY / EMAIL_FROM 미설정 — 발송 건너뜀:", subject);
    return;
  }

  try {
    const res = await fetch(RESEND_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ from, to, subject, text }),
      signal: AbortSignal.timeout(10000),
    });

    if (!res.ok) {
      console.error("[Email] 발송 실패:", res.status, await res.text());
    }
  } catch (err) {
    console.error("[Email] 발송 오류:", err);
  }
}
