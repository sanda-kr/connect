import {createClient,type SupabaseClient} from "@supabase/supabase-js";
let client:SupabaseClient|undefined;
export function getPmsClient(){
 const url=process.env.NEXT_PUBLIC_PMS_SUPABASE_URL?.trim(),key=process.env.NEXT_PUBLIC_PMS_SUPABASE_PUBLISHABLE_KEY?.trim();
 if(!url||!key||!url.startsWith("https://"))return null;
 client??=createClient(url,key,{auth:{storageKey:"connect-pms-v2",flowType:"pkce",persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
 return client;
}
