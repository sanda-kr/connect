import { NextRequest, NextResponse } from "next/server";
// Public v2 application uses its own Supabase project; legacy routes are fail-closed.
// Preserve source and data but never expose legacy single-tenant endpoints from this branch.
export function proxy(request: NextRequest) {
 const p=request.nextUrl.pathname;
 if(p==="/preview"||p==="/pms"||p.startsWith("/pms/")||p==="/api/pms/ical") return NextResponse.next();
 if(p==="/"){const url=request.nextUrl.clone();url.pathname="/pms";return NextResponse.redirect(url);}
 return new NextResponse("Not found",{status:404,headers:{"Cache-Control":"no-store"}});
}
export const config={matcher:["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"]};
