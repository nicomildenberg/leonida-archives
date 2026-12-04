import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";
import { getSupabaseEnv } from "@/utils/supabase/env";

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");

  if (code && getSupabaseEnv().isValid) {
    try {
      const cookieStore = await cookies();
      const supabase = createClient(cookieStore);
      await supabase.auth.exchangeCodeForSession(code);
    } catch (err) {
      console.error("[auth/callback] exchangeCodeForSession failed:", err);
    }
  }

  return NextResponse.redirect(`${origin}/admin`);
}
