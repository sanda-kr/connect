import { NextRequest, NextResponse } from "next/server";
export function proxy(request: NextRequest) {
 const p=request.nextUrl.pathname;
 if(p==="/preview"||p==="/pms"||p.startsWith("/pms/")||(p==="/api/pms/ical"||p==="/api/pms/sync"))return NextResponse.next();
 if(p==="/"){const url=request.nextUrl.clone();url.pathname="/pms";return NextResponse.redirect(url);}
 return new NextResponse("Not found",{status:404,headers:{"Cache-Control":"no-store"}});
}
export const config={matcher:["/((?!_next/static|_next/image|favicon.ico$).*)"]};
