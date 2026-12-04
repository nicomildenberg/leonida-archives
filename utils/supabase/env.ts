function sanitizeEnv(value: string | undefined): string {
  if (!value) return "";
  return value.trim().replace(/^['"]+|['"]+$/g, "").trim();
}

export interface SupabaseEnv {
  url: string;
  key: string;
  isValid: boolean;
}

/**
 * Reads and sanitizes Supabase URL & public key.
 * Uses explicit literal `process.env.NEXT_PUBLIC_*` property accesses so
 * Next.js / Turbopack inlines them properly in browser bundles as well.
 */
export function getSupabaseEnv(): SupabaseEnv {
  const url =
    sanitizeEnv(process.env.NEXT_PUBLIC_SUPABASE_URL) ||
    sanitizeEnv(process.env.SUPABASE_URL);

  const key =
    sanitizeEnv(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) ||
    sanitizeEnv(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) ||
    sanitizeEnv(process.env.SUPABASE_PUBLISHABLE_KEY) ||
    sanitizeEnv(process.env.SUPABASE_ANON_KEY);

  let isValidUrl = false;
  if (url) {
    try {
      const parsed = new URL(url);
      isValidUrl =
        parsed.protocol === "https:" || parsed.protocol === "http:";
    } catch {
      isValidUrl = false;
    }
  }

  return {
    url,
    key,
    isValid: Boolean(isValidUrl && key),
  };
}
