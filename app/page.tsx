import { Suspense } from "react";
import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";
import { getSupabaseEnv } from "@/utils/supabase/env";
import { resolveSeriesIdentity } from "@/utils/series";
import { Header } from "@/components/Header";
import { GalleryGrid } from "@/components/GalleryGrid";
import { Footer } from "@/components/Footer";
import { CustomCursor } from "@/components/CustomCursor";
import type { AspectRatio, Photo } from "@/types/database";

export const dynamic = "force-dynamic";

function normalizeAspectRatio(value: string | null | undefined): AspectRatio {
  if (value === "square" || value === "portrait" || value === "wide") {
    return value;
  }
  return "wide";
}

function computeEffectiveScore(photo: Photo): number {
  return (photo.ai_score ?? 50) + (photo.views_count ?? 0) * 2;
}

function sortBySeriesAndPopularity(photos: Photo[]): Photo[] {
  interface PhotoCluster {
    key: string;
    seriesSlug: string | null;
    seriesName: string | null;
    maxEffectiveScore: number;
    totalEffectiveScore: number;
    latestCreatedAt: string;
    items: Photo[];
  }

  const seriesMap = new Map<string, PhotoCluster>();
  const clusters: PhotoCluster[] = [];

  for (const photo of photos) {
    const score = computeEffectiveScore(photo);
    const { slug, name } = resolveSeriesIdentity(photo);

    if (slug) {
      const existing = seriesMap.get(slug);
      if (existing) {
        existing.items.push(photo);
        existing.totalEffectiveScore += score;
        if (score > existing.maxEffectiveScore) {
          existing.maxEffectiveScore = score;
        }
        if (photo.created_at > existing.latestCreatedAt) {
          existing.latestCreatedAt = photo.created_at;
        }
        if (!existing.seriesName && name) {
          existing.seriesName = name;
        }
      } else {
        const cluster: PhotoCluster = {
          key: `series:${slug}`,
          seriesSlug: slug,
          seriesName: name,
          maxEffectiveScore: score,
          totalEffectiveScore: score,
          latestCreatedAt: photo.created_at,
          items: [photo],
        };
        seriesMap.set(slug, cluster);
        clusters.push(cluster);
      }
    } else {
      clusters.push({
        key: `single:${photo.id}`,
        seriesSlug: null,
        seriesName: null,
        maxEffectiveScore: score,
        totalEffectiveScore: score,
        latestCreatedAt: photo.created_at,
        items: [photo],
      });
    }
  }

  // Inside each series, place the highest-scored photo FIRST as the main cover,
  // followed contiguously by the remaining shots in descending score order.
  for (const cluster of clusters) {
    if (cluster.items.length > 1) {
      cluster.items.sort((a, b) => {
        const effDiff = computeEffectiveScore(b) - computeEffectiveScore(a);
        if (effDiff !== 0) return effDiff;
        const aiDiff = (b.ai_score ?? 50) - (a.ai_score ?? 50);
        if (aiDiff !== 0) return aiDiff;
        return b.created_at.localeCompare(a.created_at);
      });
    }
  }

  // Order groups across the gallery by the highest effective score in each group
  clusters.sort((a, b) => {
    const maxDiff = b.maxEffectiveScore - a.maxEffectiveScore;
    if (maxDiff !== 0) return maxDiff;
    const avgA = a.totalEffectiveScore / a.items.length;
    const avgB = b.totalEffectiveScore / b.items.length;
    if (avgB !== avgA) return avgB - avgA;
    return b.latestCreatedAt.localeCompare(a.latestCreatedAt);
  });

  return clusters.flatMap((cluster) => {
    const count = cluster.items.length;
    return cluster.items.map((item, idx) => ({
      ...item,
      series_slug: cluster.seriesSlug,
      series_name: cluster.seriesName,
      series_tag: cluster.seriesSlug,
      series_count: count,
      series_index: idx + 1,
      is_series_cover: count > 1 && idx === 0,
    }));
  });
}

async function getOrderedPhotos(): Promise<Photo[]> {
  const { isValid } = getSupabaseEnv();
  if (!isValid) {
    console.warn(
      "[HomePage] Supabase environment variables are missing or invalid."
    );
    return [];
  }

  try {
    const cookieStore = await cookies();
    const supabase = createClient(cookieStore);

    const { data, error } = await supabase
      .from("photos")
      .select("*")
      .order("created_at", { ascending: false });

    if (error) {
      console.error("[HomePage] Failed to fetch photos:", error.message);
      return [];
    }

    const rawPhotos: Photo[] = (data ?? []).map((row) => ({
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
      series_slug: row.series_slug ?? null,
      series_name: row.series_name ?? null,
      ai_summary: row.ai_summary ?? null,
      created_at: row.created_at,
    }));

    return sortBySeriesAndPopularity(rawPhotos);
  } catch (err) {
    console.error("[HomePage] Unexpected error fetching photos:", err);
    return [];
  }
}

async function GalleryContent() {
  const photos = await getOrderedPhotos();
  return <GalleryGrid photos={photos} />;
}

function GallerySkeleton() {
  return (
    <div className="w-full flex flex-col gap-[20px]">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-[20px]">
        <div className="h-[340px] rounded-xl bg-[var(--bg-surface)] animate-pulse" />
        <div className="h-[340px] rounded-xl bg-[var(--bg-surface)] animate-pulse" />
        <div className="h-[340px] rounded-xl bg-[var(--bg-surface)] animate-pulse" />
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-[20px]">
        <div className="h-[340px] rounded-xl bg-[var(--bg-surface)] animate-pulse" />
        <div className="h-[340px] rounded-xl bg-[var(--bg-surface)] animate-pulse" />
      </div>
    </div>
  );
}

export default function HomePage() {
  return (
    <main className="w-full">
      <CustomCursor />
      <Header />

      {/* Full-Width Justified Photo Grid ordered by Series + Effective Popularity */}
      <section
        aria-label="Leonida Photographs"
        className="w-full px-4 sm:px-5 md:px-8 mt-5 md:mt-10"
      >
        <Suspense fallback={<GallerySkeleton />}>
          <GalleryContent />
        </Suspense>
      </section>

      <Footer />
    </main>
  );
}
