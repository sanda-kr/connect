"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export default function BottomNav({ isOwner }: { isOwner: boolean }) {
  const pathname = usePathname();
  const items = [
    { href: "/", label: "홈", icon: "🏠" },
    { href: "/calendar", label: "달력", icon: "📅" },
    { href: "/cleaning", label: "청소", icon: "🧹" },
    ...(isOwner ? [{ href: "/messages", label: "메시지", icon: "💬" }] : []),
    ...(isOwner ? [{ href: "/properties", label: "숙소", icon: "⚙️" }] : []),
  ];

  return (
    <nav className="fixed inset-x-0 bottom-0 z-10 mx-auto flex w-full max-w-lg border-t border-gray-200 bg-white">
      {items.map((item) => {
        const active =
          item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            className={`flex flex-1 flex-col items-center gap-0.5 py-2 text-xs ${
              active ? "font-semibold text-gray-900" : "text-gray-400"
            }`}
          >
            <span className="text-lg leading-none">{item.icon}</span>
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
