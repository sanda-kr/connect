import type { Metadata } from "next";
import { BRAND } from "@/lib/brand";
import "./globals.css";
export const metadata:Metadata={title:BRAND.name+" | 숙박 운영 워크스페이스",description:"예약·청소·정산 관리",robots:{index:false,follow:false}};
export default function RootLayout({children}:Readonly<{children:React.ReactNode}>){return <html lang="ko" className="h-full antialiased"><body className="min-h-full flex flex-col">{children}</body></html>}
