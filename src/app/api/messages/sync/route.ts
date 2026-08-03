import { createClient } from "@/lib/supabase/server";
import { getPlatformAdapter } from "@/lib/platform-adapters";
import { NextRequest, NextResponse } from "next/server";

export async function POST(req: NextRequest) {
  try {
    const supabase = await createClient();

    // 요청이 서버 간 호출인지 확인 (선택사항: 보안 토큰 추가 가능)
    const authHeader = req.headers.get("authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { propertyId, platform } = await req.json();

    if (!propertyId || !platform) {
      return NextResponse.json(
        { error: "propertyId and platform are required" },
        { status: 400 }
      );
    }

    // 1. 플랫폼 통합 정보 조회
    const { data: integration, error: integErr } = await supabase
      .from("platform_integrations")
      .select("*")
      .eq("property_id", propertyId)
      .eq("platform", platform)
      .single();

    if (integErr || !integration) {
      return NextResponse.json(
        { error: "Platform integration not found" },
        { status: 404 }
      );
    }

    if (!integration.is_active) {
      return NextResponse.json(
        { error: "Platform integration is disabled" },
        { status: 403 }
      );
    }

    // 2. 플랫폼 어댑터 가져오기
    const adapter = getPlatformAdapter(platform);

    // 3. 인증 검증
    const isValid = await adapter.validateAuth(integration.auth_data || {});
    if (!isValid) {
      return NextResponse.json(
        { error: "Invalid platform credentials" },
        { status: 401 }
      );
    }

    // 4. 메시지 수집
    const messages = await adapter.fetchMessages(
      {
        platform,
        authData: integration.auth_data || {},
      },
      integration.last_synced_at ? new Date(integration.last_synced_at) : undefined
    );

    // 5. DB에 메시지 저장 (중복 제거)
    if (messages.length > 0) {
      const { error: insertErr } = await supabase
        .from("messages")
        .upsert(
          messages.map((msg) => ({
            property_id: propertyId,
            source: platform,
            external_id: msg.externalId,
            guest_name: msg.guestName,
            guest_contact: msg.guestContact,
            subject: msg.subject,
            body: msg.body,
            external_created_at: msg.externalCreatedAt,
            updated_at: new Date(),
          })),
          { onConflict: "property_id,source,external_id" }
        );

      if (insertErr) {
        console.error("[Sync] Insert error:", insertErr);
        return NextResponse.json(
          { error: insertErr.message },
          { status: 500 }
        );
      }
    }

    // 6. last_synced_at 업데이트
    await supabase
      .from("platform_integrations")
      .update({ last_synced_at: new Date().toISOString() })
      .eq("id", integration.id);

    return NextResponse.json({
      success: true,
      messagesCount: messages.length,
    });
  } catch (err) {
    console.error("[Messages Sync] Error:", err);
    return NextResponse.json(
      { error: "Failed to sync messages" },
      { status: 500 }
    );
  }
}
