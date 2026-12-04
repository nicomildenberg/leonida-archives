export function sanitizeEnvValue(value: string | undefined): string {
  if (!value) return "";

  let cleaned = value.trim();

  // Strip accidental KEY_NAME= prefix if pasted as KEY=VALUE
  cleaned = cleaned.replace(/^[A-Z][A-Z0-9_]*\s*=\s*/, "").trim();

  // Strip surrounding quotes, backticks, or angle brackets
  cleaned = cleaned.replace(/^['"`<]+|['"`>]+$/g, "").trim();

  // Unwrap Markdown link syntax: [label](target) -> target
  const markdownLinkMatch = cleaned.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
  if (markdownLinkMatch) {
    cleaned = markdownLinkMatch[2].trim();
  }

  // Strip any remaining quotes/backticks/angle brackets
  return cleaned.replace(/^['"`<]+|['"`>]+$/g, "").trim();
}

export function sanitizeSupabaseUrl(value: string | undefined): string {
  let cleaned = sanitizeEnvValue(value);
  if (!cleaned) return "";

  // If Markdown or extra text still wraps an embedded https://*.supabase.* URL, extract it
  if (!/^https?:\/\//i.test(cleaned)) {
    const embeddedUrlMatch = cleaned.match(
      /https?:\/\/[a-zA-Z0-9.-]+\.supabase\.(?:co|in|red)(?::\d+)?/i
    );
    if (embeddedUrlMatch) {
      cleaned = embeddedUrlMatch[0];
    } else if (/^[a-zA-Z0-9-]+\.supabase\.(?:co|in|red)$/i.test(cleaned)) {
      cleaned = `https://${cleaned}`;
    }
  }

  return cleaned.replace(/\/+$/, "");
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
    sanitizeSupabaseUrl(process.env.NEXT_PUBLIC_SUPABASE_URL) ||
    sanitizeSupabaseUrl(process.env.SUPABASE_URL);

  const key =
    sanitizeEnvValue(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) ||
    sanitizeEnvValue(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) ||
    sanitizeEnvValue(process.env.SUPABASE_PUBLISHABLE_KEY) ||
    sanitizeEnvValue(process.env.SUPABASE_ANON_KEY);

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
