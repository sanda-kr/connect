import {createClient} from "@supabase/supabase-js";
import ical from "node-ical";
import {timingSafeEqual} from "node:crypto";
import {NextRequest,NextResponse} from "next/server";
import {allowedCalendarUrl,readLimited,parseCalendar} from "@/lib/ical-import.mjs";
import {decryptFeed,feedAAD} from "@/lib/feed-crypto.mjs";
export const runtime="nodejs";
export const maxDuration=60;
type Feed={id:string;workspace_id:string;property_id:string;channel:string;lease_id:string;ciphertext:string};
export async function GET(req:NextRequest){
 const secret=process.env.CRON_SECRET,provided=req.headers.get("authorization")??"";
 const expected=Buffer.from("Bearer "+(secret??"")),actual=Buffer.from(provided);
 if(!secret||secret.length<24||actual.length!==expected.length||!timingSafeEqual(actual,expected))return NextResponse.json({error:"not authorized"},{status:401});
 const url=process.env.NEXT_PUBLIC_PMS_SUPABASE_URL,key=process.env.PMS_SYNC_SERVICE_ROLE_KEY,enc=process.env.PMS_FEED_ENCRYPTION_KEY;
 if(process.env.PMS_SYNC_ENABLED!=="true"||!url||!key||!enc)return NextResponse.json({error:"sync disabled"},{status:503});
 const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
 const claim=await db.rpc("pms_claim_feeds",{max_count:3});
 if(claim.error||!Array.isArray(claim.data))return NextResponse.json({error:"claim unavailable"},{status:503});
 let success=0,failed=0;
 for(const f of claim.data as Feed[]){
  let failure="feed_failed";
  try{
   const target=allowedCalendarUrl(decryptFeed(f.ciphertext,enc,feedAAD(f.workspace_id,f.property_id,f.channel)),f.channel);
   const response=await fetch(target,{redirect:"error",signal:AbortSignal.timeout(10000),cache:"no-store"});
   if(!response.ok)throw Error("feed failed");
   const events=parseCalendar(await readLimited(response.body,524288),ical.sync.parseICS);
   const result=await db.rpc("pms_finish_feed",{payload:{connection_id:f.id,lease_id:f.lease_id,events}});
   if(result.error){failure=result.error.code==="23505"?"reservation_conflict":"invalid_feed";throw Error("apply failed")}
   success++;
  }catch{
   // Never log decrypted URLs, tokens, imported guest content, or provider response bodies.
   await db.rpc("pms_finish_feed",{payload:{connection_id:f.id,lease_id:f.lease_id,error:failure}});
   failed++;
  }
 }
 return NextResponse.json({success,failed},{headers:{"Cache-Control":"no-store"}});
}
