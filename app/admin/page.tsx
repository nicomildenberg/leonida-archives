import { Suspense } from "react";
import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";
import { getSupabaseEnv } from "@/utils/supabase/env";
import { resolveSeriesIdentity } from "@/utils/series";
import { Header } from "@/components/Header";
import { AdminLogin } from "@/components/AdminLogin";
import { AdminDashboard } from "@/components/AdminDashboard";
import { Footer } from "@/components/Footer";
import type { AspectRatio, Photo } from "@/types/database";

export const dynamic = "force-dynamic";

function normalizeAspectRatio(value: string | null | undefined): AspectRatio {
  if (value === "square" || value === "portrait" || value === "wide") {
    return value;
  }
  return "wide";
}

interface AdminSessionData {
  configured: boolean;
  userEmail: string | null;
  photos: Photo[];
}

async function loadAdminState(): Promise<AdminSessionData> {
  const { isValid } = getSupabaseEnv();
  if (!isValid) {
    return { configured: false, userEmail: null, photos: [] };
  }

  try {
    const cookieStore = await cookies();
    const supabase = createClient(cookieStore);

    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return { configured: true, userEmail: null, photos: [] };
    }

    const { data, error } = await supabase
      .from("photos")
      .select("*")
      .order("created_at", { ascending: false });

    if (error) {
      console.error("[AdminPage] Failed to load photos:", error.message);
    }

    const photos: Photo[] = (data ?? []).map((row) => {
      const { slug, name } = resolveSeriesIdentity(row);
      return {
        id: row.id,
        image_url: row.image_url,
        title: row.title ?? "",
        location: row.location ?? null,
        caption: row.caption ?? null,
        aspect_ratio: normalizeAspectRatio(row.aspect_ratio),
        is_hero: Boolean(row.is_hero),
        width: row.width ?? null,
        height: row.height ?? null,
        ai_score: typeof row.ai_score === "number" ? row.ai_score : 50,
        views_count: typeof row.views_count === "number" ? row.views_count : 0,
        series_tag: slug,
        series_slug: slug,
        series_name: name,
        ai_summary: row.ai_summary ?? null,
        created_at: row.created_at,
      };
    });

    return {
      configured: true,
      userEmail: user.email ?? "Authenticated Curator",
      photos,
    };
  } catch (err) {
    console.error("[AdminPage] Unexpected error:", err);
    return { configured: true, userEmail: null, photos: [] };
  }
}

async function AdminContent() {
  const state = await loadAdminState();

  if (!state.configured) {
    return (
      <div className="mx-auto max-w-[520px] py-16 text-center">
        <h2 className="font-deco text-3xl tracking-[0.04em] text-[var(--text-primary)]">
          SUPABASE CONFIGURATION REQUIRED
        </h2>
        <p className="mt-2 text-[13px] leading-relaxed text-[var(--text-secondary)]">
          Set{" "}
          <code className="text-[var(--text-primary)]">
            NEXT_PUBLIC_SUPABASE_URL
          </code>{" "}
          and{" "}
          <code className="text-[var(--text-primary)]">
            NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
          </code>{" "}
          (or{" "}
          <code className="text-[var(--text-primary)]">
            NEXT_PUBLIC_SUPABASE_ANON_KEY
          </code>
          ) in your environment variables and redeploy.
        </p>
      </div>
    );
  }

  if (!state.userEmail) {
    return <AdminLogin />;
  }

  return (
    <AdminDashboard
      userEmail={state.userEmail}
      initialPhotos={state.photos}
    />
  );
}

export default function AdminPage() {
  return (
    <main className="w-full">
      <Header />
      <div className="w-full px-5 md:px-8 mt-6">
        <Suspense
          fallback={
            <div className="py-20 font-deco text-[16px] tracking-[0.14em] text-[var(--accent-gold)]">
              CHECKING SESSION...
            </div>
          }
        >
          <AdminContent />
        </Suspense>
      </div>
      <Footer />
    </main>
  );
}
