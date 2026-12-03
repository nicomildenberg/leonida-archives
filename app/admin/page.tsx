import { Suspense } from "react";
import { io } from "next/cache";
import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";
import { Header } from "@/components/Header";
import { AdminLogin } from "@/components/AdminLogin";
import { AdminDashboard } from "@/components/AdminDashboard";
import { Footer } from "@/components/Footer";
import type { AspectRatio, Photo } from "@/types/database";

function normalizeAspectRatio(value: string | null | undefined): AspectRatio {
  if (value === "square" || value === "portrait" || value === "wide") {
    return value;
  }
  return "wide";
}

async function AdminContent() {
  await io();
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return <AdminLogin />;
  }

  const { data } = await supabase
    .from("photos")
    .select("*")
    .order("created_at", { ascending: false });

  const photos: Photo[] = (data ?? []).map((row) => ({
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
    series_tag: row.series_tag ?? null,
    created_at: row.created_at,
  }));

  return (
    <AdminDashboard
      userEmail={user.email ?? "Authenticated Curator"}
      initialPhotos={photos}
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
