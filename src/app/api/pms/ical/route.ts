import {createClient} from "@supabase/supabase-js";
import ical from "node-ical";
import {NextRequest,NextResponse} from "next/server";
import {allowedCalendarUrl,readLimited,parseCalendar} from "@/lib/ical-import.mjs";
import {encryptFeed,feedAAD} from "@/lib/feed-crypto.mjs";
export const runtime="nodejs";
export async function POST(req:NextRequest){
 const auth=req.headers.get("authorization"),url=process.env.NEXT_PUBLIC_PMS_SUPABASE_URL,key=process.env.NEXT_PUBLIC_PMS_SUPABASE_PUBLISHABLE_KEY;
 if(!auth?.startsWith("Bearer ")||!url||!key)return NextResponse.json({error:"not authorized"},{status:401});
 try{
 const supabase=createClient(url,key,{global:{headers:{Authorization:auth}},auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
 const {data:{user},error:authError}=await supabase.auth.getUser(auth.slice(7));if(authError||!user||!user.email_confirmed_at)return NextResponse.json({error:"not authorized"},{status:401});
 const body=JSON.parse(await readLimited(req.body,800000)) as Record<string,unknown>;
 const w=String(body.workspace_id??""),p=String(body.property_id??""),channel=String(body.channel??"");
 if(!/^[0-9a-f-]{36}$/i.test(w)||!/^[0-9a-f-]{36}$/i.test(p)||!["airbnb","booking","trip","agoda","other"].includes(channel))return NextResponse.json({error:"invalid import"},{status:400});
 const m=await supabase.from("pms_memberships").select("role").eq("workspace_id",w).eq("user_id",user.id).eq("active",true).maybeSingle();
 if(m.error||!m.data||!["owner","manager"].includes(m.data.role))return NextResponse.json({error:"not authorized"},{status:403});
 const property=await supabase.from("pms_properties").select("id").eq("workspace_id",w).eq("id",p).maybeSingle();if(property.error||!property.data)return NextResponse.json({error:"not authorized"},{status:403});
 let text=String(body.text??""),feed=String(body.url??"");
 if(Boolean(text)===Boolean(feed))return NextResponse.json({error:"provide one source"},{status:400});
 if(feed){const target=allowedCalendarUrl(feed,channel);const response=await fetch(target,{redirect:"error",signal:AbortSignal.timeout(10000),cache:"no-store"});if(!response.ok)throw Error("feed failed");text=await readLimited(response.body,524288)}
 if(new TextEncoder().encode(text).length>524288)throw Error("file too large");
 const events=parseCalendar(text,ical.sync.parseICS);
 if(body.remember===true){
  if(!feed||!process.env.PMS_FEED_ENCRYPTION_KEY||!["airbnb","booking"].includes(channel))return NextResponse.json({error:"scheduled connection unavailable"},{status:503});
  const ciphertext=encryptFeed(allowedCalendarUrl(feed,channel),process.env.PMS_FEED_ENCRYPTION_KEY,feedAAD(w,p,channel));
  const saved=await supabase.rpc("pms_save_feed",{payload:{workspace_id:w,property_id:p,channel,ciphertext,events}});
  if(saved.error)return NextResponse.json({error:saved.error.code==="23505"?"overlapping reservation":"invalid import"},{status:409});
  return NextResponse.json({count:events.length,connectionSaved:true});
 }
 if(!events.length)return NextResponse.json({count:0});
 const result=await supabase.rpc("pms_command",{action:"import_calendar",payload:{workspace_id:w,property_id:p,channel,events}});
 if(result.error)return NextResponse.json({error:result.error.code==="23505"?"overlapping reservation":"invalid import"},{status:409});
 return NextResponse.json({count:events.length});
 }catch{return NextResponse.json({error:"invalid import"},{status:400})}
}
