import { createClient } from "@/lib/supabase/server";
import { logout } from "../(auth)/actions";
import BottomNav from "./bottom-nav";

export default async function AppLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { data: profile } = await supabase
    .from("profiles")
    .select("name, role")
    .eq("id", user!.id)
    .single();
  const isOwner = profile?.role === "owner";

  return (
    <div className="mx-auto min-h-dvh w-full max-w-lg bg-gray-50 pb-20">
      <header className="sticky top-0 z-10 flex items-center justify-between border-b border-gray-200 bg-white px-4 py-3">
        <span className="text-lg font-bold">Connect</span>
        <div className="flex items-center gap-3 text-sm text-gray-600">
          <span>
            {profile?.name}
            {isOwner ? " (사장님)" : ""}
          </span>
          <form action={logout}>
            <button className="text-xs text-gray-400 underline">로그아웃</button>
          </form>
        </div>
      </header>
      <main className="px-4 py-4">{children}</main>
      <BottomNav isOwner={isOwner} />
    </div>
  );
}
