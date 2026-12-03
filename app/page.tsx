import { Suspense } from "react";
import { io } from "next/cache";
import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";
import { Header } from "@/components/Header";
import { GalleryGrid } from "@/components/GalleryGrid";
import { Footer } from "@/components/Footer";
import { CustomCursor } from "@/components/CustomCursor";
import type { AspectRatio, Photo } from "@/types/database";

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
    maxEffectiveScore: number;
    latestCreatedAt: string;
    items: Photo[];
  }

  const seriesMap = new Map<string, PhotoCluster>();
  const clusters: PhotoCluster[] = [];

  for (const photo of photos) {
    const score = computeEffectiveScore(photo);
    const normalizedTag = photo.series_tag?.trim().toLowerCase() || null;

    if (normalizedTag) {
      const existing = seriesMap.get(normalizedTag);
      if (existing) {
        existing.items.push(photo);
        if (score > existing.maxEffectiveScore) {
          existing.maxEffectiveScore = score;
        }
        if (photo.created_at > existing.latestCreatedAt) {
          existing.latestCreatedAt = photo.created_at;
        }
      } else {
        const cluster: PhotoCluster = {
          key: `series:${normalizedTag}`,
          maxEffectiveScore: score,
          latestCreatedAt: photo.created_at,
          items: [photo],
        };
        seriesMap.set(normalizedTag, cluster);
        clusters.push(cluster);
      }
    } else {
      clusters.push({
        key: `single:${photo.id}`,
        maxEffectiveScore: score,
        latestCreatedAt: photo.created_at,
        items: [photo],
      });
    }
  }

  // Sort photos within each series by individual effectiveScore desc, then newest first
  for (const cluster of clusters) {
    if (cluster.items.length > 1) {
      cluster.items.sort((a, b) => {
        const diff = computeEffectiveScore(b) - computeEffectiveScore(a);
        if (diff !== 0) return diff;
        return b.created_at.localeCompare(a.created_at);
      });
    }
  }

  // Sort clusters descending by highest effectiveScore in the group (tie-break by newest)
  clusters.sort((a, b) => {
    const scoreDiff = b.maxEffectiveScore - a.maxEffectiveScore;
    if (scoreDiff !== 0) return scoreDiff;
    return b.latestCreatedAt.localeCompare(a.latestCreatedAt);
  });

  return clusters.flatMap((c) => c.items);
}

async function getOrderedPhotos(): Promise<Photo[]> {
  await io();
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);

  const { data } = await supabase
    .from("photos")
    .select("*")
    .order("created_at", { ascending: false });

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
    created_at: row.created_at,
  }));

  return sortBySeriesAndPopularity(rawPhotos);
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
        className="w-full px-5 md:px-8 mt-8 md:mt-10"
      >
        <Suspense fallback={<GallerySkeleton />}>
          <GalleryContent />
        </Suspense>
      </section>

      <Footer />
    </main>
  );
}
