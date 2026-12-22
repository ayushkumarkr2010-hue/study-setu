import { createClient } from "@supabase/supabase-js";
export const url = process.env.NEXT_PUBLIC_SUPABASE_URL || "https://example.supabase.co";
export const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "missing";
export const supabase = createClient(url, key);
export type Pdf = { id: string; title: string; subject: string; path: string; created_at: string };
export const fileUrl = (path: string, download?: string) =>
  supabase.storage.from("pdfs").getPublicUrl(path, download ? { download } : undefined).data.publicUrl;
