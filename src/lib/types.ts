export type Role = "owner" | "staff";

export type Platform =
  | "airbnb"
  | "booking"
  | "trip"
  | "m33"
  | "liveanywhere"
  | "other";

export interface Profile {
  id: string;
  email: string;
  name: string | null;
  role: Role;
  cleaner_priority: number | null;
}

export interface Property {
  id: string;
  name: string;
  address: string | null;
  memo: string | null;
  offer_timeout_hours: number;
}

export interface IcalFeed {
  id: string;
  property_id: string;
  platform: Platform;
  url: string;
  last_synced_at: string | null;
}

export interface Reservation {
  id: string;
  property_id: string;
  feed_id: string;
  platform: Platform;
  uid: string;
  summary: string | null;
  checkin: string; // YYYY-MM-DD
  checkout: string; // YYYY-MM-DD
}

export type AssignmentState = "unassigned" | "offering" | "assigned";

export type OfferStatus = "pending" | "accepted" | "declined" | "expired";

export interface CleaningTask {
  id: string;
  property_id: string;
  reservation_id: string | null;
  due_date: string; // YYYY-MM-DD
  status: "pending" | "done";
  note: string | null;
  completed_at: string | null;
  completed_by: string | null;
  assigned_to: string | null;
  assignment_state: AssignmentState;
}

export interface CleaningOffer {
  id: string;
  task_id: string;
  cleaner_id: string;
  priority: number;
  status: OfferStatus;
  sent_at: string;
  expires_at: string;
  responded_at: string | null;
}

export interface CleaningPhoto {
  id: string;
  task_id: string;
  storage_path: string;
  uploaded_by: string | null;
  created_at: string;
}

export const PLATFORM_LABELS: Record<Platform, string> = {
  airbnb: "에어비앤비",
  booking: "부킹닷컴",
  trip: "Trip.com",
  m33: "33m2",
  liveanywhere: "리브애니웨어",
  other: "기타",
};

// 달력/목록에서 플랫폼 구분용 배경색 (Tailwind 클래스)
export const PLATFORM_COLORS: Record<Platform, string> = {
  airbnb: "bg-rose-500",
  booking: "bg-blue-600",
  trip: "bg-sky-500",
  m33: "bg-amber-500",
  liveanywhere: "bg-emerald-500",
  other: "bg-gray-400",
};

// 체크아웃 칩 테두리용 (Tailwind는 완성된 클래스 문자열만 인식하므로 별도 맵 유지)
export const PLATFORM_BORDER_COLORS: Record<Platform, string> = {
  airbnb: "border-rose-500",
  booking: "border-blue-600",
  trip: "border-sky-500",
  m33: "border-amber-500",
  liveanywhere: "border-emerald-500",
  other: "border-gray-400",
};

// 오늘 날짜를 한국 시간 기준 YYYY-MM-DD 로
export function todayKST(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(
    new Date()
  );
}

// "2026-07-20" → "7월 20일 (일)"
export function formatKoreanDate(dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const weekday = ["일", "월", "화", "수", "목", "금", "토"][
    new Date(y, m - 1, d).getDay()
  ];
  return `${m}월 ${d}일 (${weekday})`;
}

// "2026-07-20" → "7/20"
export function shortDate(dateStr: string): string {
  const [, m, d] = dateStr.split("-").map(Number);
  return `${m}/${d}`;
}
