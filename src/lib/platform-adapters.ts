// 각 플랫폼의 채팅 수집 로직을 구현하기 위한 기초 타입

export interface PlatformIntegration {
  platform: string;
  authData: Record<string, string>;
}

export interface MessagePayload {
  externalId: string;
  guestName: string;
  guestContact: string;
  subject: string;
  body: string;
  externalCreatedAt: Date;
}

export interface PlatformAdapter {
  // 플랫폼에서 새 메시지를 가져옴
  fetchMessages(
    integration: PlatformIntegration,
    lastSyncTime?: Date
  ): Promise<MessagePayload[]>;

  // 플랫폼 인증 검증
  validateAuth(authData: Record<string, string>): Promise<boolean>;
}

// ============================================================
// Airbnb 어댑터 (스텁 - 실제 구현은 Airbnb API 문서 참고)
// ============================================================
export class AirbnbAdapter implements PlatformAdapter {
  async fetchMessages(
    integration: PlatformIntegration,
    lastSyncTime?: Date
  ): Promise<MessagePayload[]> {
    // TODO: Airbnb Messaging API를 사용해 메시지 수집
    // https://www.airbnb.co.kr/help/article/2857
    // 필요: Host API access token
    console.log("Airbnb sync not yet implemented");
    return [];
  }

  async validateAuth(authData: Record<string, string>): Promise<boolean> {
    // TODO: Airbnb token 유효성 검증
    return !!authData.accessToken;
  }
}

// ============================================================
// 33m2 어댑터 (스텁)
// ============================================================
export class M33Adapter implements PlatformAdapter {
  async fetchMessages(
    integration: PlatformIntegration,
    lastSyncTime?: Date
  ): Promise<MessagePayload[]> {
    // TODO: 33m2 API를 사용해 문의/메시지 수집
    console.log("33m2 sync not yet implemented");
    return [];
  }

  async validateAuth(authData: Record<string, string>): Promise<boolean> {
    return !!authData.apiKey;
  }
}

// ============================================================
// 카카오톡 어댑터 (스텁)
// ============================================================
export class KakaoAdapter implements PlatformAdapter {
  async fetchMessages(
    integration: PlatformIntegration,
    lastSyncTime?: Date
  ): Promise<MessagePayload[]> {
    // TODO: 카카오톡 비즈니스 API 또는 웹훅을 사용해 메시지 수집
    console.log("Kakao sync not yet implemented");
    return [];
  }

  async validateAuth(authData: Record<string, string>): Promise<boolean> {
    return !!authData.roomId;
  }
}

// ============================================================
// 플랫폼별 어댑터 팩토리
// ============================================================
export function getPlatformAdapter(platform: string): PlatformAdapter {
  switch (platform.toLowerCase()) {
    case "airbnb":
      return new AirbnbAdapter();
    case "m33":
    case "33m2":
      return new M33Adapter();
    case "kakao":
      return new KakaoAdapter();
    default:
      throw new Error(`Unknown platform: ${platform}`);
  }
}
