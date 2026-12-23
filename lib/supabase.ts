import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabasePublishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

if (!supabaseUrl || !supabasePublishableKey) {
  throw new Error(
    "Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.",
  );
}

// This is the browser-safe publishable/anon key only. Never use a service-role
// key in a client component.
export const supabase = createClient(supabaseUrl, supabasePublishableKey, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});

export type Pdf = {
  id: string;
  title: string;
  description: string | null;
  category: string;
  subject: string;
  board: string;
  academic_year: string;
  section: string;
  status: "published" | "draft";
  path: string;
  created_at: string;
};

export function fileUrl(path: string, download?: string) {
  const { data } = supabase.storage.from("study-materials").getPublicUrl(path, {
    download: download || false,
  });
  return data.publicUrl;
}
