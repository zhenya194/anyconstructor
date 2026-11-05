import type { User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

export type Profile = { display_name: string | null };

/** Returns the user's profile, creating the row (from auth metadata) when it is missing. */
export async function loadOrCreateProfile(user: User): Promise<Profile> {
  const { data } = await supabase.from("profiles").select("display_name").eq("id", user.id).maybeSingle();
  if (data) return data;

  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  const display_name =
    (typeof meta["display_name"] === "string" && meta["display_name"]) ||
    (typeof meta["full_name"] === "string" && meta["full_name"]) ||
    (typeof meta["name"] === "string" && meta["name"]) ||
    null;

  const { data: created } = await supabase
    .from("profiles")
    .insert({ id: user.id, display_name })
    .select("display_name")
    .maybeSingle();
  return created ?? { display_name };
}

/** Saves the display name to both the profile table and auth metadata. */
export async function saveDisplayName(user: User, displayName: string): Promise<void> {
  const trimmed = displayName.trim();
  const { error } = await supabase.from("profiles").upsert({ id: user.id, display_name: trimmed || null });
  if (error) throw error;
  const { error: metaError } = await supabase.auth.updateUser({ data: { display_name: trimmed || null } });
  if (metaError) throw metaError;
}
