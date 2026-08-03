import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";

export default async function MessagesPage() {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  // 호스트인지 확인
  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();

  if (profile?.role !== "owner") {
    return (
      <div className="text-center py-12">
        <p className="text-gray-600">사장님만 접근 가능합니다.</p>
      </div>
    );
  }

  // 숙소 목록 조회
  const { data: properties } = await supabase
    .from("properties")
    .select(
      `
      id,
      name,
      messages (
        id,
        reservation_id,
        sent_by,
        body,
        guest_name,
        created_at,
        reservations:reservation_id (
          id,
          summary,
          checkin,
          checkout
        )
      )
    `
    )
    .order("name");

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">메시지 관리</h1>

      {!properties || properties.length === 0 ? (
        <div className="rounded-lg border border-gray-200 bg-gray-50 p-8 text-center">
          <p className="text-gray-600">등록된 숙소가 없습니다.</p>
        </div>
      ) : (
        <div className="space-y-4">
          {properties.map((property: any) => (
            <div key={property.id} className="rounded-lg border border-gray-200 p-4">
              <h2 className="mb-4 text-lg font-semibold">{property.name}</h2>

              {!property.messages || property.messages.length === 0 ? (
                <p className="text-gray-500">메시지가 없습니다.</p>
              ) : (
                <div className="space-y-3">
                  {property.messages.map((msg: any) => (
                    <div
                      key={msg.id}
                      className={`rounded-lg border-l-4 p-3 ${
                        msg.sent_by === "guest"
                          ? "border-blue-500 bg-blue-50"
                          : "border-green-500 bg-green-50"
                      }`}
                    >
                      <div className="flex items-start justify-between">
                        <div>
                          <p className="font-semibold text-gray-900">
                            {msg.sent_by === "guest" ? msg.guest_name : "사장님"}
                          </p>
                          {msg.reservations && (
                            <p className="text-xs text-gray-600">
                              예약: {msg.reservations.summary} ({msg.reservations.checkin} ~
                              {msg.reservations.checkout})
                            </p>
                          )}
                        </div>
                        <span className="text-xs text-gray-500">
                          {new Date(msg.created_at).toLocaleString("ko-KR")}
                        </span>
                      </div>
                      <p className="mt-2 text-gray-800">{msg.body}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
