"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export async function addProperty(formData: FormData) {
  const name = String(formData.get("name") ?? "").trim();
  if (!name) return;

  const supabase = await createClient();
  await supabase.from("properties").insert({
    name,
    address: String(formData.get("address") ?? "").trim() || null,
    memo: String(formData.get("memo") ?? "").trim() || null,
  });
  revalidatePath("/", "layout");
}

export async function deleteProperty(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  if (!id) return;

  const supabase = await createClient();
  await supabase.from("properties").delete().eq("id", id);
  revalidatePath("/", "layout");
}

export async function addFeed(formData: FormData) {
  const propertyId = String(formData.get("property_id") ?? "");
  const platform = String(formData.get("platform") ?? "");
  const url = String(formData.get("url") ?? "").trim();
  if (!propertyId || !platform || !url) return;

  const supabase = await createClient();
  await supabase.from("ical_feeds").insert({
    property_id: propertyId,
    platform,
    url,
  });
  revalidatePath("/", "layout");
}

export async function deleteFeed(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  if (!id) return;

  const supabase = await createClient();
  await supabase.from("ical_feeds").delete().eq("id", id);
  revalidatePath("/", "layout");
}
