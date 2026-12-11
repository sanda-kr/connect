// Official hostname and path allowlist, no redirects, no custom port/credentials.
export function allowedCalendarUrl(raw,channel){
 const u=new URL(raw);
 if(u.protocol!=="https:"||u.port||u.username||u.password||u.hash||raw.length>2048)throw Error("invalid feed URL");
 const airbnb=["www.airbnb.com","www.airbnb.co.kr","airbnb.com"].includes(u.hostname)&&/^\/calendar\/ical\/[0-9]+\.ics$/i.test(u.pathname);
 const booking=u.hostname==="ical.booking.com"&&/^\/v1\/export\?*/.test(u.pathname);
 if(!((channel==="airbnb"&&airbnb)||(channel==="booking"&&booking)))throw Error("unsupported feed URL");
 return u.toString();
}
export async function readLimited(stream,max){
 if(!stream)throw Error("empty body");
 const reader=stream.getReader();let size=0;const decoder=new TextDecoder("utf-8",{fatal:true});let out="";
 try{while(true){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>max){await reader.cancel();throw Error("size limit")}out+=decoder.decode(value,{stream:true})}return out+decoder.decode()}finally{reader.releaseLock()}
}
export function parseCalendar(text,parser){
 if(!/^BEGIN:VCALENDAR\s*$/mi.test(text)||!/^END:VCALENDAR\s*$/mi.test(text)||/^RRULE[:;]/mi.test(text)||/^RECURRENCE-ID[:;]/mi.test(text))throw Error("invalid or recurring calendar");
 const entries=parser(text),rows=[],seen=new Set();
 function date(d,dayOnly){if(!(d instanceof Date)||!Number.isFinite(d.getTime()))throw Error("invalid date");return dayOnly?[d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-"):new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Seoul"}).format(d)}
 for(const ev of Object.values(entries)){if(ev?.type!=="VEVENT")continue;if(String(ev.status??"").toUpperCase()==="CANCELLED"||/not available|blocked|closed|unavailable|차단/i.test(String(ev.summary??"")))continue;const uid=String(ev.uid??"");if(!uid||uid.length>200||seen.has(uid))throw Error("invalid or duplicate UID");const checkin=date(ev.start,ev.datetype==="date"),checkout=date(ev.end,ev.datetype==="date");if(checkout<=checkin)continue;seen.add(uid);rows.push({uid,checkin,checkout});if(rows.length>200)throw Error("too many events")}
 return rows;
}
