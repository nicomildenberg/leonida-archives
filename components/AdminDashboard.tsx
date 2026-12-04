"use client";

import { useState, useRef, useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/utils/supabase/client";
import {
  compressImageToWebP,
  formatBytes,
  type CompressedImageResult,
} from "@/utils/compressImage";
import {
  formatSlugAsTitle,
  resolveSeriesIdentity,
  toSeriesSlug,
} from "@/utils/series";
import { revalidateGallery } from "@/app/actions/revalidate";
import type { Photo } from "@/types/database";

const LEONIDA_REGIONS = [
  "Vice Beach",
  "Ocean Drive",
  "Vice City",
  "Grassrivers",
  "Leonida Keys",
  "Port Gellhorn",
  "Ambrosia",
];

interface QueuedCapture extends CompressedImageResult {
  localId: string;
  fileName: string;
}

interface CurationApiResult {
  score: number;
  series_slug?: string | null;
  series_name?: string | null;
  ai_summary?: string | null;
  matched_existing?: boolean;
  fallback?: boolean;
  reason?: string;
}

interface SeriesSummary {
  slug: string;
  name: string;
  count: number;
}

function extractStoragePath(imageUrl: string): string | null {
  const marker = "/storage/v1/object/public/photos/";
  const idx = imageUrl.indexOf(marker);
  if (idx === -1) return null;
  return decodeURIComponent(imageUrl.slice(idx + marker.length));
}

function buildManualSeriesPair(
  rawInput: string,
  existingMap: Map<string, SeriesSummary>
): { slug: string | null; name: string | null } {
  const trimmed = rawInput.trim();
  const slug = toSeriesSlug(trimmed);
  if (!slug) return { slug: null, name: null };

  const existing = existingMap.get(slug);
  if (existing) {
    // If the user typed a custom capitalized title (not just the raw slug), preserve their new display name
    const looksLikeSlug = trimmed === slug || trimmed === `#${slug}`;
    return {
      slug,
      name: looksLikeSlug ? existing.name : trimmed,
    };
  }

  const looksLikeKebab = /^[a-z0-9-]+$/.test(trimmed);
  return {
    slug,
    name: looksLikeKebab ? formatSlugAsTitle(slug) : trimmed,
  };
}

async function requestAiCuration(
  blob: Blob,
  options?: { excludePhotoId?: string; title?: string }
): Promise<CurationApiResult> {
  try {
    const formData = new FormData();
    formData.append("file", blob, "capture.webp");
    if (options?.excludePhotoId) {
      formData.append("excludePhotoId", options.excludePhotoId);
    }
    if (options?.title) {
      formData.append("title", options.title);
    }

    const response = await fetch("/api/curate", {
      method: "POST",
      body: formData,
    });

    if (!response.ok) {
      return { score: 50, fallback: true };
    }

    const json = (await response.json()) as CurationApiResult;
    const score =
      typeof json.score === "number" && Number.isFinite(json.score)
        ? Math.max(0, Math.min(100, Math.round(json.score)))
        : 50;

    return {
      score,
      series_slug: json.series_slug ?? null,
      series_name: json.series_name ?? null,
      ai_summary: json.ai_summary ?? null,
      matched_existing: json.matched_existing,
      fallback: json.fallback,
      reason: json.reason,
    };
  } catch {
    return { score: 50, fallback: true };
  }
}

export function AdminDashboard({
  userEmail,
  initialPhotos,
}: {
  userEmail: string;
  initialPhotos: Photo[];
}) {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const queueRef = useRef<QueuedCapture[]>([]);

  const [photos, setPhotos] = useState<Photo[]>(initialPhotos);
  const [queue, setQueue] = useState<QueuedCapture[]>([]);
  const [compressing, setCompressing] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  // Optional upload fields (blank = AI auto-detects series)
  const [seriesInput, setSeriesInput] = useState("");
  const [location, setLocation] = useState("");
  const [showMoreDetails, setShowMoreDetails] = useState(false);
  const [title, setTitle] = useState("");
  const [caption, setCaption] = useState("");

  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  // Filter & batch unification state
  const [activeSeriesFilter, setActiveSeriesFilter] = useState<string>("ALL");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkSeriesInput, setBulkSeriesInput] = useState("");
  const [savingBulk, setSavingBulk] = useState(false);

  // Inline manual curation editing state
  const [editingPhotoId, setEditingPhotoId] = useState<string | null>(null);
  const [editScore, setEditScore] = useState<number>(50);
  const [editSeriesName, setEditSeriesName] = useState<string>("");
  const [savingEditId, setSavingEditId] = useState<string | null>(null);
  const [rescoringId, setRescoringId] = useState<string | null>(null);

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    queueRef.current = queue;
  }, [queue]);

  useEffect(() => {
    return () => {
      queueRef.current.forEach((item) => URL.revokeObjectURL(item.previewUrl));
    };
  }, []);

  // Aggregate existing series with counts
  const existingSeriesMap = useMemo(() => {
    const map = new Map<string, SeriesSummary>();
    for (const p of photos) {
      const { slug, name } = resolveSeriesIdentity(p);
      if (!slug || !name) continue;
      const prev = map.get(slug);
      if (prev) {
        prev.count += 1;
      } else {
        map.set(slug, { slug, name, count: 1 });
      }
    }
    return map;
  }, [photos]);

  const existingSeries = useMemo(() => {
    return Array.from(existingSeriesMap.values()).sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return a.name.localeCompare(b.name);
    });
  }, [existingSeriesMap]);

  const filteredPhotos = useMemo(() => {
    if (activeSeriesFilter === "ALL") return photos;
    if (activeSeriesFilter === "SOLO") {
      return photos.filter((p) => !resolveSeriesIdentity(p).slug);
    }
    return photos.filter(
      (p) => resolveSeriesIdentity(p).slug === activeSeriesFilter
    );
  }, [photos, activeSeriesFilter]);

  const toggleSelectPhoto = (photoId: string) => {
    setSelectedIds((prev) =>
      prev.includes(photoId)
        ? prev.filter((id) => id !== photoId)
        : [...prev, photoId]
    );
  };

  const handleBulkUnifySeries = async (detachSolo = false) => {
    if (selectedIds.length === 0) return;

    const target = detachSolo
      ? { slug: null, name: null }
      : buildManualSeriesPair(bulkSeriesInput, existingSeriesMap);

    if (!detachSolo && !target.slug) {
      setFeedback({
        type: "error",
        message: "Digite ou escolha o nome da série para unificar as fotos selecionadas.",
      });
      return;
    }

    setSavingBulk(true);
    setFeedback(null);

    try {
      const supabase = createClient();
      const { error } = await supabase
        .from("photos")
        .update({
          series_slug: target.slug,
          series_name: target.name,
          series_tag: target.slug,
        })
        .in("id", selectedIds);

      if (error) throw new Error(error.message);

      setPhotos((prev) =>
        prev.map((item) =>
          selectedIds.includes(item.id)
            ? {
                ...item,
                series_slug: target.slug,
                series_name: target.name,
                series_tag: target.slug,
              }
            : item
        )
      );

      const updatedCount = selectedIds.length;
      setSelectedIds([]);
      setBulkSeriesInput("");
      await revalidateGallery();
      router.refresh();

      setFeedback({
        type: "success",
        message: detachSolo
          ? `${updatedCount} FOTOS SEPARADAS DE SÉRIE`
          : `${updatedCount} FOTOS UNIFICADAS EM "${target.name}" (#${target.slug})`,
      });
    } catch (err) {
      setFeedback({
        type: "error",
        message:
          err instanceof Error ? err.message : "Falha ao unificar série.",
      });
    } finally {
      setSavingBulk(false);
    }
  };

  const handleFilesSelected = async (fileList: FileList | null | undefined) => {
    if (!fileList || fileList.length === 0) return;

    const imageFiles = Array.from(fileList).filter((f) =>
      f.type.startsWith("image/")
    );
    if (imageFiles.length === 0) {
      setFeedback({
        type: "error",
        message: "Please select valid image files (JPG, PNG, WebP, AVIF).",
      });
      return;
    }

    setFeedback(null);
    setCompressing(true);

    try {
      const processed: QueuedCapture[] = [];
      for (const file of imageFiles) {
        const result = await compressImageToWebP(file);
        processed.push({
          ...result,
          localId: crypto.randomUUID(),
          fileName: file.name,
        });
      }

      setQueue((prev) => [...prev, ...processed]);
    } catch (err) {
      setFeedback({
        type: "error",
        message:
          err instanceof Error
            ? err.message
            : "Failed to compress one or more images.",
      });
    } finally {
      setCompressing(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  };

  const removeQueuedItem = (localId: string) => {
    setQueue((prev) => {
      const target = prev.find((item) => item.localId === localId);
      if (target) {
        URL.revokeObjectURL(target.previewUrl);
      }
      return prev.filter((item) => item.localId !== localId);
    });
  };

  const clearQueue = () => {
    queue.forEach((item) => URL.revokeObjectURL(item.previewUrl));
    setQueue([]);
    setTitle("");
    setLocation("");
    setCaption("");
    setSeriesInput("");
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (queue.length === 0) return;

    setUploading(true);
    setFeedback(null);

    const supabase = createClient();
    const publishedPhotos: Photo[] = [];
    const manualOverride = buildManualSeriesPair(
      seriesInput,
      existingSeriesMap
    );
    let fallbackNotice: string | undefined;

    try {
      for (let i = 0; i < queue.length; i++) {
        const item = queue[i];
        const stepPrefix =
          queue.length > 1 ? `[${i + 1}/${queue.length}] ` : "";

        const trimmedTitle = title.trim();
        const itemTitle =
          trimmedTitle && queue.length > 1
            ? `${trimmedTitle} #${i + 1}`
            : trimmedTitle;

        // 1. Automatic Editorial Curation + Series Continuity via Gemini
        setUploadProgress(`${stepPrefix}CURATING & MATCHING SERIES...`);
        const curation = await requestAiCuration(item.blob, {
          title: itemTitle,
        });
        if (curation.fallback && curation.reason) {
          fallbackNotice = curation.reason;
        }

        const finalSeriesSlug =
          manualOverride.slug ?? toSeriesSlug(curation.series_slug);
        const finalSeriesName =
          manualOverride.name ??
          (curation.series_name?.trim() ||
            (finalSeriesSlug ? formatSlugAsTitle(finalSeriesSlug) : null));

        // 2. Upload WebP to Supabase Storage
        setUploadProgress(
          `${stepPrefix}UPLOADING (AI ${curation.score}${
            finalSeriesSlug ? ` • #${finalSeriesSlug}` : ""
          })...`
        );

        const uniqueId = crypto.randomUUID();
        const storagePath = `captures/${Date.now()}-${uniqueId}.webp`;

        const { error: storageError } = await supabase.storage
          .from("photos")
          .upload(storagePath, item.blob, {
            contentType: "image/webp",
            upsert: false,
          });

        if (storageError) {
          throw new Error(storageError.message);
        }

        const {
          data: { publicUrl },
        } = supabase.storage.from("photos").getPublicUrl(storagePath);

        const { data: inserted, error: dbError } = await supabase
          .from("photos")
          .insert({
            image_url: publicUrl,
            title: itemTitle,
            location: location.trim() || null,
            caption: caption.trim() || null,
            aspect_ratio: item.suggestedAspectRatio,
            width: item.width,
            height: item.height,
            ai_score: curation.score,
            series_slug: finalSeriesSlug,
            series_name: finalSeriesName,
            series_tag: finalSeriesSlug,
            ai_summary: curation.ai_summary ?? null,
          })
          .select()
          .single();

        if (dbError) {
          await supabase.storage.from("photos").remove([storagePath]);
          throw new Error(dbError.message);
        }

        publishedPhotos.push({
          id: inserted.id,
          image_url: inserted.image_url,
          title: inserted.title ?? "",
          location: inserted.location ?? null,
          caption: inserted.caption ?? null,
          aspect_ratio:
            inserted.aspect_ratio === "square" ||
            inserted.aspect_ratio === "portrait"
              ? inserted.aspect_ratio
              : "wide",
          is_hero: Boolean(inserted.is_hero),
          width: inserted.width ?? item.width,
          height: inserted.height ?? item.height,
          ai_score:
            typeof inserted.ai_score === "number"
              ? inserted.ai_score
              : curation.score,
          views_count:
            typeof inserted.views_count === "number" ? inserted.views_count : 0,
          series_tag: inserted.series_slug ?? finalSeriesSlug,
          series_slug: inserted.series_slug ?? finalSeriesSlug,
          series_name: inserted.series_name ?? finalSeriesName,
          ai_summary: inserted.ai_summary ?? curation.ai_summary ?? null,
          created_at: inserted.created_at,
        });
      }

      setPhotos((prev) => [...publishedPhotos.reverse(), ...prev]);
      const count = publishedPhotos.length;
      const avgScore = Math.round(
        publishedPhotos.reduce((acc, p) => acc + p.ai_score, 0) / count
      );
      clearQueue();
      setShowMoreDetails(false);
      await revalidateGallery();
      router.refresh();

      setFeedback({
        type: "success",
        message: fallbackNotice
          ? `PUBLISHED (${fallbackNotice})`
          : count === 1
          ? `1 CAPTURE PUBLISHED • AI ${avgScore}${
              publishedPhotos[0]?.series_name
                ? ` • ${publishedPhotos[0].series_name}`
                : ""
            }`
          : `${count} CAPTURES PUBLISHED • AVG AI ${avgScore}/100`,
      });
    } catch (err) {
      if (publishedPhotos.length > 0) {
        setPhotos((prev) => [...publishedPhotos.reverse(), ...prev]);
        await revalidateGallery();
        router.refresh();
      }
      setFeedback({
        type: "error",
        message: err instanceof Error ? err.message : "Upload failed.",
      });
    } finally {
      setUploading(false);
      setUploadProgress(null);
    }
  };

  const openInlineEdit = (photo: Photo) => {
    const { name, slug } = resolveSeriesIdentity(photo);
    setEditingPhotoId(photo.id);
    setEditScore(photo.ai_score ?? 50);
    setEditSeriesName(name ?? slug ?? "");
  };

  const handleSaveManualEdit = async (photoId: string, forceSolo = false) => {
    setSavingEditId(photoId);
    setFeedback(null);

    const clampedScore = Math.max(
      0,
      Math.min(100, Math.round(Number(editScore) || 0))
    );
    const resolved = forceSolo
      ? { slug: null, name: null }
      : buildManualSeriesPair(editSeriesName, existingSeriesMap);

    try {
      const supabase = createClient();
      const { error } = await supabase
        .from("photos")
        .update({
          ai_score: clampedScore,
          series_slug: resolved.slug,
          series_name: resolved.name,
          series_tag: resolved.slug,
        })
        .eq("id", photoId);

      if (error) {
        throw new Error(error.message);
      }

      setPhotos((prev) =>
        prev.map((item) =>
          item.id === photoId
            ? {
                ...item,
                ai_score: clampedScore,
                series_slug: resolved.slug,
                series_name: resolved.name,
                series_tag: resolved.slug,
              }
            : item
        )
      );

      setEditingPhotoId(null);
      await revalidateGallery();
      router.refresh();
    } catch (err) {
      setFeedback({
        type: "error",
        message:
          err instanceof Error ? err.message : "Failed to update curation.",
      });
    } finally {
      setSavingEditId(null);
    }
  };

  const handleRescoreExisting = async (photo: Photo) => {
    setRescoringId(photo.id);
    setFeedback(null);

    try {
      const imgRes = await fetch(photo.image_url);
      const blob = await imgRes.blob();
      const curation = await requestAiCuration(blob, {
        excludePhotoId: photo.id,
        title: photo.title,
      });

      if (curation.fallback && curation.reason) {
        setFeedback({
          type: "error",
          message: curation.reason,
        });
        return;
      }

      const nextSlug =
        toSeriesSlug(curation.series_slug) ?? photo.series_slug ?? null;
      const nextName =
        curation.series_name?.trim() ||
        photo.series_name ||
        (nextSlug ? formatSlugAsTitle(nextSlug) : null);

      const supabase = createClient();
      const { error } = await supabase
        .from("photos")
        .update({
          ai_score: curation.score,
          series_slug: nextSlug,
          series_name: nextName,
          series_tag: nextSlug,
          ai_summary: curation.ai_summary ?? photo.ai_summary,
        })
        .eq("id", photo.id);

      if (error) throw new Error(error.message);

      setPhotos((prev) =>
        prev.map((item) =>
          item.id === photo.id
            ? {
                ...item,
                ai_score: curation.score,
                series_slug: nextSlug,
                series_name: nextName,
                series_tag: nextSlug,
                ai_summary: curation.ai_summary ?? item.ai_summary,
              }
            : item
        )
      );
      if (editingPhotoId === photo.id) {
        setEditScore(curation.score);
        setEditSeriesName(nextName ?? "");
      }

      await revalidateGallery();
      router.refresh();
    } catch (err) {
      setFeedback({
        type: "error",
        message: err instanceof Error ? err.message : "AI re-score failed.",
      });
    } finally {
      setRescoringId(null);
    }
  };

  const handleDelete = async (photo: Photo) => {
    setDeletingId(photo.id);
    setFeedback(null);

    try {
      const supabase = createClient();
      const storagePath = extractStoragePath(photo.image_url);

      if (storagePath) {
        await supabase.storage.from("photos").remove([storagePath]);
      }

      const { error } = await supabase
        .from("photos")
        .delete()
        .eq("id", photo.id);

      if (error) {
        throw new Error(error.message);
      }

      setPhotos((prev) => prev.filter((item) => item.id !== photo.id));
      setSelectedIds((prev) => prev.filter((id) => id !== photo.id));
      setConfirmDeleteId(null);
      await revalidateGallery();
      router.refresh();
    } catch (err) {
      setFeedback({
        type: "error",
        message:
          err instanceof Error ? err.message : "Failed to delete photograph.",
      });
    } finally {
      setDeletingId(null);
    }
  };

  const handleSignOut = async () => {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.refresh();
  };

  const totalOriginal = queue.reduce((acc, q) => acc + q.originalSize, 0);
  const totalCompressed = queue.reduce((acc, q) => acc + q.compressedSize, 0);
  const totalSavings =
    totalOriginal > 0
      ? Math.round((1 - totalCompressed / totalOriginal) * 100)
      : 0;

  return (
    <div className="w-full pb-16">
      {/* Shared datalist for series_name / series_slug autocomplete */}
      <datalist id="leonida-series-datalist">
        {existingSeries.map((s) => (
          <option key={s.slug} value={s.name}>
            #{s.slug} ({s.count})
          </option>
        ))}
      </datalist>

      {/* Studio Subbar */}
      <div className="pb-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-[var(--border-subtle)]">
        <div className="flex items-center gap-3">
          <h2 className="font-deco text-3xl sm:text-4xl tracking-[0.03em] leading-none text-[var(--text-primary)]">
            CURATOR ARCHIVE
          </h2>
          <span className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-0.5 font-deco text-[13px] tracking-[0.12em] text-[var(--accent-gold)]">
            {String(photos.length).padStart(2, "0")} FRAMES
          </span>
        </div>

        <div className="flex items-center gap-4">
          <span className="text-[12px] text-[var(--text-secondary)] truncate max-w-[220px]">
            {userEmail}
          </span>
          <button
            type="button"
            onClick={handleSignOut}
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--accent-gold)] px-3.5 py-1.5 font-deco text-[14px] tracking-[0.1em] text-[var(--text-primary)] transition-colors cursor-pointer"
          >
            SIGN OUT
          </button>
        </div>
      </div>

      {/* Main Two-Column Workspace */}
      <div className="mt-10 grid grid-cols-1 lg:grid-cols-[440px_1fr] gap-10 xl:gap-14 items-start">
        {/* Left: Direct WebP + Gemini AI Curation & Auto Series Grouping */}
        <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6">
          <div className="flex items-baseline justify-between">
            <h2 className="font-deco text-[22px] tracking-[0.05em] text-[var(--text-primary)]">
              UPLOAD CAPTURES
            </h2>
            <span className="font-deco text-[13px] tracking-[0.12em] text-[var(--accent-gold)]">
              AI SERIES • WEBP
            </span>
          </div>
          <p className="mt-1 text-[13px] leading-relaxed text-[var(--text-secondary)]">
            Gemini 3.5 avalia a nota (0–100) e identifica automaticamente se a
            foto pertence a um ensaio/carro já existente no arquivo.
          </p>

          <form onSubmit={handlePublish} className="mt-5 space-y-4">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              onChange={(e) => handleFilesSelected(e.target.files)}
              className="hidden"
              id="photo-upload-input"
            />

            {/* Dropzone */}
            <label
              htmlFor="photo-upload-input"
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                handleFilesSelected(e.dataTransfer.files);
              }}
              className={`flex flex-col items-center justify-center rounded-lg border border-dashed px-5 py-10 text-center transition-colors cursor-pointer ${
                isDragging
                  ? "border-[var(--accent-gold)] bg-[var(--bg-elevated)]"
                  : "border-[var(--border-subtle)] bg-[var(--bg-primary)]/55 hover:border-[var(--accent-gold)]/70"
              }`}
            >
              <span className="font-deco text-[17px] tracking-[0.08em] text-[var(--heading-primary)]">
                {compressing
                  ? "COMPRESSING TO WEBP..."
                  : queue.length > 0
                  ? "+ ADD MORE SCREENSHOTS"
                  : "DROP SCREENSHOTS OR CLICK TO SELECT"}
              </span>
              <span className="mt-1 text-[12px] text-[var(--text-secondary)]">
                Auto-grouped by vehicle/shoot • Uncropped WebP
              </span>
            </label>

            {/* Queued Previews */}
            {queue.length > 0 && (
              <div className="space-y-3 pt-1">
                <div className="flex items-center justify-between text-[12px] text-[var(--text-secondary)]">
                  <span className="font-deco text-[14px] tracking-[0.1em] text-[var(--accent-gold)]">
                    {queue.length} {queue.length === 1 ? "FILE" : "FILES"} READY
                  </span>
                  <span>
                    {formatBytes(totalOriginal)} →{" "}
                    <strong className="text-[var(--text-primary)]">
                      {formatBytes(totalCompressed)}
                    </strong>
                    {totalSavings > 0 ? ` (-${totalSavings}%)` : ""}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2.5 max-h-[260px] overflow-y-auto pr-0.5">
                  {queue.map((item) => (
                    <div
                      key={item.localId}
                      className="relative overflow-hidden rounded-md border border-[var(--border-subtle)] bg-[var(--bg-primary)] p-1.5"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={item.previewUrl}
                        alt={item.fileName}
                        className="w-full h-auto max-h-[125px] object-contain rounded"
                      />
                      <button
                        type="button"
                        onClick={() => removeQueuedItem(item.localId)}
                        aria-label="Remove from queue"
                        className="absolute top-2.5 right-2.5 flex h-6 w-6 items-center justify-center rounded bg-[#09080E]/90 text-white text-[13px] hover:bg-red-500 cursor-pointer"
                      >
                        ×
                      </button>
                      <div className="mt-1 flex items-center justify-between px-1 text-[11px] text-[var(--text-secondary)]">
                        <span>
                          {item.width}×{item.height}
                        </span>
                        <span>{formatBytes(item.compressedSize)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Optional Manual Series Override */}
            <div className="pt-1">
              <label
                htmlFor="photo-series-tag"
                className="block font-deco text-[14px] tracking-[0.1em] text-[var(--accent-gold)] mb-1.5"
              >
                SÉRIE / ENSAIO{" "}
                <span className="opacity-65">
                  (VAZIO = DETECÇÃO AUTOMÁTICA PELA IA)
                </span>
              </label>
              <input
                id="photo-series-tag"
                type="text"
                list="leonida-series-datalist"
                value={seriesInput}
                onChange={(e) => setSeriesInput(e.target.value)}
                placeholder="Deixe vazio p/ IA detectar ou force ex: Cheetah Roxo"
                className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3.5 py-2 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/55 focus:border-[var(--accent-gold)] focus:outline-none transition-colors"
              />

              {existingSeries.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {existingSeries.map((s) => {
                    const active = toSeriesSlug(seriesInput) === s.slug;
                    return (
                      <button
                        key={s.slug}
                        type="button"
                        onClick={() => setSeriesInput(active ? "" : s.name)}
                        className={`rounded border px-2.5 py-0.5 font-deco text-[12px] tracking-[0.09em] transition-colors cursor-pointer ${
                          active
                            ? "border-[var(--accent-gold)] bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                            : "border-[var(--border-subtle)] bg-[var(--bg-primary)]/45 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        {s.name} ({s.count})
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Optional Region Chips */}
            <div>
              <label
                htmlFor="photo-location"
                className="block font-deco text-[14px] tracking-[0.1em] text-[var(--accent-gold)] mb-1.5"
              >
                LEONIDA REGION <span className="opacity-65">(OPTIONAL)</span>
              </label>
              <input
                id="photo-location"
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="Vice Beach, Ocean Drive, Port Gellhorn..."
                className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3.5 py-2 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/55 focus:border-[var(--accent-gold)] focus:outline-none transition-colors"
              />

              <div className="mt-2 flex flex-wrap gap-1.5">
                {LEONIDA_REGIONS.map((region) => {
                  const active = location === region;
                  return (
                    <button
                      key={region}
                      type="button"
                      onClick={() => setLocation(active ? "" : region)}
                      className={`rounded border px-2.5 py-0.5 font-deco text-[12px] tracking-[0.09em] transition-colors cursor-pointer ${
                        active
                          ? "border-[var(--accent-gold)] bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                          : "border-[var(--border-subtle)] bg-[var(--bg-primary)]/45 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      {region}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 1-Click Publish CTA */}
            <button
              type="submit"
              disabled={uploading || compressing || queue.length === 0}
              className="w-full rounded-md bg-[var(--accent-gold)] hover:opacity-90 px-4 py-2.5 font-deco text-[18px] tracking-[0.1em] text-[#09080E] disabled:opacity-40 transition-opacity cursor-pointer"
            >
              {uploading
                ? uploadProgress ?? "CURATING & PUBLISHING..."
                : queue.length > 1
                ? `CURATE & PUBLISH ${queue.length} CAPTURES`
                : "CURATE & PUBLISH CAPTURE"}
            </button>

            {/* Optional Title & Caption */}
            <div className="pt-1 border-t border-[var(--border-subtle)]">
              <button
                type="button"
                onClick={() => setShowMoreDetails((prev) => !prev)}
                className="flex w-full items-center justify-between py-2 font-deco text-[13px] tracking-[0.1em] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
              >
                <span>OPTIONAL NOTES (TITLE, CAPTION)</span>
                <span className="text-[15px]">
                  {showMoreDetails ? "−" : "+"}
                </span>
              </button>

              {showMoreDetails && (
                <div className="mt-2 space-y-3 pb-1">
                  <div>
                    <label
                      htmlFor="photo-title"
                      className="block font-deco text-[13px] tracking-[0.1em] text-[var(--accent-gold)] mb-1"
                    >
                      TITLE (OPTIONAL)
                    </label>
                    <input
                      id="photo-title"
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="Leave blank if untitled"
                      className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/55 focus:border-[var(--accent-gold)] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="photo-caption"
                      className="block font-deco text-[13px] tracking-[0.1em] text-[var(--accent-gold)] mb-1"
                    >
                      CAPTION (OPTIONAL)
                    </label>
                    <textarea
                      id="photo-caption"
                      rows={2}
                      value={caption}
                      onChange={(e) => setCaption(e.target.value)}
                      placeholder="Optional field notes..."
                      className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/55 focus:border-[var(--accent-gold)] focus:outline-none resize-none"
                    />
                  </div>
                </div>
              )}
            </div>

            {feedback && (
              <div
                className={`rounded-md border px-3.5 py-2 font-deco text-[14px] tracking-[0.08em] ${
                  feedback.type === "error"
                    ? "border-red-400/40 bg-red-500/10 text-red-300"
                    : "border-[var(--accent-gold)]/50 bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                }`}
              >
                {feedback.message}
              </div>
            )}
          </form>
        </section>

        {/* Right: Logged Frames with Series Filter, Multi-Photo Unify & Inline Editor */}
        <section>
          <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
            <h2 className="font-deco text-[22px] tracking-[0.05em] text-[var(--text-primary)]">
              LOGGED FRAMES
            </h2>
            <span className="text-[12px] text-[var(--text-secondary)]">
              Grouped by{" "}
              <code className="rounded bg-[var(--bg-surface)] px-1.5 py-0.5 text-[11px] text-[var(--text-primary)]">
                series_slug
              </code>{" "}
              • Cover &amp; feed ranked by{" "}
              <code className="rounded bg-[var(--bg-surface)] px-1.5 py-0.5 text-[11px] text-[var(--text-primary)]">
                max(ai_score + views × 2)
              </code>
            </span>
          </div>

          {/* Series Filter Pills */}
          {photos.length > 0 && existingSeries.length > 0 && (
            <div className="mb-4 flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setActiveSeriesFilter("ALL")}
                className={`rounded-md border px-2.5 py-1 font-deco text-[12px] tracking-[0.09em] transition-colors cursor-pointer ${
                  activeSeriesFilter === "ALL"
                    ? "border-[var(--accent-gold)] bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                    : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                TODAS ({photos.length})
              </button>
              {existingSeries.map((s) => (
                <button
                  key={s.slug}
                  type="button"
                  onClick={() =>
                    setActiveSeriesFilter(
                      activeSeriesFilter === s.slug ? "ALL" : s.slug
                    )
                  }
                  className={`rounded-md border px-2.5 py-1 font-deco text-[12px] tracking-[0.09em] transition-colors cursor-pointer ${
                    activeSeriesFilter === s.slug
                      ? "border-[var(--accent-gold)] bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                      : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {s.name} ({s.count})
                </button>
              ))}
            </div>
          )}

          {/* Batch Unification Bar (shown when 1+ frames are selected) */}
          {selectedIds.length > 0 && (
            <div className="mb-5 rounded-xl border border-[var(--accent-gold)]/60 bg-[var(--bg-surface)] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-deco text-[15px] tracking-[0.1em] text-[var(--accent-gold)]">
                  {selectedIds.length}{" "}
                  {selectedIds.length === 1
                    ? "FOTO SELECIONADA"
                    : "FOTOS SELECIONADAS"}{" "}
                  — UNIFICAR OU MOVER SÉRIE
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedIds([])}
                  className="font-deco text-[12px] tracking-[0.1em] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  LIMPAR SELEÇÃO
                </button>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  list="leonida-series-datalist"
                  value={bulkSeriesInput}
                  onChange={(e) => setBulkSeriesInput(e.target.value)}
                  placeholder="Nome da série p/ unificar (ex: Cheetah Classic Magenta)"
                  className="flex-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/55 focus:border-[var(--accent-gold)] focus:outline-none"
                />
                <button
                  type="button"
                  disabled={savingBulk}
                  onClick={() => handleBulkUnifySeries(false)}
                  className="rounded-md bg-[var(--accent-gold)] px-4 py-2 font-deco text-[14px] tracking-[0.1em] text-[#09080E] hover:opacity-90 disabled:opacity-50 cursor-pointer"
                >
                  {savingBulk ? "SALVANDO..." : "UNIFICAR SÉRIE"}
                </button>
                <button
                  type="button"
                  disabled={savingBulk}
                  onClick={() => handleBulkUnifySeries(true)}
                  className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 font-deco text-[13px] tracking-[0.1em] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50 cursor-pointer"
                >
                  DEIXAR AVULSA
                </button>
              </div>

              {existingSeries.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {existingSeries.map((s) => (
                    <button
                      key={`bulk-${s.slug}`}
                      type="button"
                      onClick={() => setBulkSeriesInput(s.name)}
                      className="rounded border border-[var(--border-subtle)] bg-[var(--bg-primary)]/60 px-2 py-0.5 font-deco text-[11px] tracking-[0.09em] text-[var(--text-secondary)] hover:border-[var(--accent-gold)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      → {s.name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {photos.length === 0 ? (
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-8 py-16 text-center">
              <p className="font-deco text-[16px] tracking-[0.12em] text-[var(--accent-gold)]">
                NO FRAMES LOGGED YET — DROP CAPTURES ON THE LEFT
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
              {filteredPhotos.map((photo, index) => {
                const isConfirming = confirmDeleteId === photo.id;
                const isDeleting = deletingId === photo.id;
                const isEditing = editingPhotoId === photo.id;
                const isSavingEdit = savingEditId === photo.id;
                const isRescoring = rescoringId === photo.id;
                const isSelected = selectedIds.includes(photo.id);

                const frameNum = `#${String(index + 1).padStart(2, "0")}`;
                const effectiveScore =
                  (photo.ai_score ?? 50) + (photo.views_count ?? 0) * 2;
                const { slug: seriesSlug, name: seriesName } =
                  resolveSeriesIdentity(photo);
                const seriesCount = seriesSlug
                  ? existingSeriesMap.get(seriesSlug)?.count ?? 1
                  : 0;

                return (
                  <article
                    key={photo.id}
                    className={`flex flex-col justify-between overflow-hidden rounded-xl border transition-colors bg-[var(--bg-surface)] ${
                      isSelected
                        ? "border-[var(--accent-gold)] ring-1 ring-[var(--accent-gold)]/50"
                        : "border-[var(--border-subtle)]"
                    }`}
                  >
                    <div>
                      <div className="relative w-full bg-[var(--bg-primary)]">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={photo.image_url}
                          alt={photo.title || seriesName || `Frame ${frameNum}`}
                          loading="lazy"
                          className="block w-full h-auto max-h-[240px] object-contain mx-auto"
                        />

                        {/* Top-left Series Pill (click to filter or quick-open edit) */}
                        {seriesName && (
                          <button
                            type="button"
                            onClick={() => openInlineEdit(photo)}
                            title={`Slug: #${seriesSlug} — clique para editar série`}
                            className="absolute top-2.5 left-2.5 max-w-[75%] truncate rounded-md border border-white/15 bg-[#09080E]/85 hover:border-[#FFB703]/70 backdrop-blur-md px-2 py-0.5 font-deco text-[12px] tracking-[0.09em] text-[#FFE4B5] cursor-pointer"
                          >
                            {seriesName}
                            {seriesCount > 1 ? ` (${seriesCount})` : ""}
                          </button>
                        )}

                        {/* Top-right Multi-Select Checkbox Button for Batch Unification */}
                        <button
                          type="button"
                          onClick={() => toggleSelectPhoto(photo.id)}
                          title="Selecionar foto para unificar série em lote"
                          aria-label="Selecionar foto para unificar série"
                          className={`absolute top-2.5 right-2.5 flex h-6 w-6 items-center justify-center rounded-md border text-[12px] font-bold transition-colors cursor-pointer ${
                            isSelected
                              ? "border-[#FFB703] bg-[#FFB703] text-[#09080E]"
                              : "border-white/20 bg-[#09080E]/80 text-white/70 hover:border-white/50"
                          }`}
                        >
                          {isSelected ? "✓" : ""}
                        </button>

                        {/* Bottom HUD: AI Score, Clicks & Effective Rank */}
                        <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between gap-2 pointer-events-none">
                          <span className="inline-flex items-center gap-1.5 rounded-md border border-white/12 bg-[#09080E]/85 backdrop-blur-md px-2 py-0.5 font-deco text-[12px] tracking-[0.09em] text-white">
                            <span className="text-[#FFB703]">
                              AI {photo.ai_score}
                            </span>
                            <span className="opacity-35">•</span>
                            <span className="text-white/85">
                              {photo.views_count}{" "}
                              {photo.views_count === 1 ? "CLICK" : "CLICKS"}
                            </span>
                          </span>

                          <span className="rounded-md border border-white/12 bg-[#09080E]/85 backdrop-blur-md px-2 py-0.5 font-deco text-[12px] tracking-[0.09em] text-white/75">
                            RANK {effectiveScore}
                          </span>
                        </div>
                      </div>

                      {/* Metadata Summary */}
                      <div className="px-3.5 pt-2.5 flex items-baseline justify-between gap-2">
                        <span className="text-[12px] text-[var(--text-secondary)] truncate">
                          {photo.title?.trim()
                            ? photo.title
                            : seriesSlug
                            ? `#${seriesSlug}`
                            : "Avulsa (sem série)"}
                        </span>
                        {photo.location?.trim() && (
                          <span className="font-deco text-[12px] tracking-[0.08em] text-[var(--text-secondary)] shrink-0">
                            {photo.location}
                          </span>
                        )}
                      </div>

                      {/* Inline Manual Curation & Series Unification Editor */}
                      {isEditing && (
                        <div className="mx-3.5 mt-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-primary)]/75 p-3 space-y-2.5">
                          <div className="grid grid-cols-[82px_1fr] gap-2.5">
                            <div>
                              <label className="block font-deco text-[11px] tracking-[0.1em] text-[var(--accent-gold)] mb-1">
                                AI SCORE
                              </label>
                              <input
                                type="number"
                                min={0}
                                max={100}
                                value={editScore}
                                onChange={(e) =>
                                  setEditScore(Number(e.target.value))
                                }
                                className="w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-[13px] text-[var(--text-primary)] focus:border-[var(--accent-gold)] focus:outline-none"
                              />
                            </div>

                            <div>
                              <label className="block font-deco text-[11px] tracking-[0.1em] text-[var(--accent-gold)] mb-1">
                                SÉRIE (NOME / SLUG)
                              </label>
                              <input
                                type="text"
                                list="leonida-series-datalist"
                                value={editSeriesName}
                                onChange={(e) =>
                                  setEditSeriesName(e.target.value)
                                }
                                placeholder="ex: Cheetah Classic Magenta"
                                className="w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/55 focus:border-[var(--accent-gold)] focus:outline-none"
                              />
                            </div>
                          </div>

                          {toSeriesSlug(editSeriesName) && (
                            <p className="text-[11px] text-[var(--text-secondary)]">
                              Slug unificado:{" "}
                              <code className="text-[var(--text-primary)]">
                                #{toSeriesSlug(editSeriesName)}
                              </code>
                            </p>
                          )}

                          {/* 1-Click Quick Unify Chips into Existing Series */}
                          {existingSeries.length > 0 && (
                            <div className="flex flex-wrap gap-1 pt-0.5">
                              {existingSeries.map((s) => (
                                <button
                                  key={`chip-${photo.id}-${s.slug}`}
                                  type="button"
                                  onClick={() => setEditSeriesName(s.name)}
                                  className={`rounded border px-2 py-0.5 font-deco text-[11px] tracking-[0.08em] cursor-pointer ${
                                    toSeriesSlug(editSeriesName) === s.slug
                                      ? "border-[var(--accent-gold)] bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                                      : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                                  }`}
                                >
                                  {s.name}
                                </button>
                              ))}
                              {seriesSlug && (
                                <button
                                  type="button"
                                  disabled={isSavingEdit}
                                  onClick={() =>
                                    handleSaveManualEdit(photo.id, true)
                                  }
                                  className="rounded border border-red-400/30 px-2 py-0.5 font-deco text-[11px] tracking-[0.08em] text-red-300 hover:bg-red-500/10 cursor-pointer"
                                >
                                  SEPARAR (SOLO)
                                </button>
                              )}
                            </div>
                          )}

                          <div className="flex items-center justify-between pt-1 border-t border-[var(--border-subtle)]/60">
                            <button
                              type="button"
                              disabled={isRescoring}
                              onClick={() => handleRescoreExisting(photo)}
                              className="font-deco text-[12px] tracking-[0.09em] text-[var(--accent-gold)] hover:opacity-80 disabled:opacity-45 cursor-pointer"
                            >
                              {isRescoring
                                ? "CURATING..."
                                : "↻ RE-CURATE AI"}
                            </button>

                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setEditingPhotoId(null)}
                                className="font-deco text-[12px] tracking-[0.09em] text-[var(--text-secondary)] hover:text-[var(--text-primary)] px-2 py-0.5 cursor-pointer"
                              >
                                CANCEL
                              </button>
                              <button
                                type="button"
                                disabled={isSavingEdit}
                                onClick={() => handleSaveManualEdit(photo.id)}
                                className="rounded bg-[var(--accent-gold)] px-2.5 py-0.5 font-deco text-[12px] tracking-[0.09em] text-[#09080E] hover:opacity-90 disabled:opacity-50 cursor-pointer"
                              >
                                {isSavingEdit ? "SAVING..." : "SAVE"}
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Card Footer Controls */}
                    <div className="p-3.5 mt-2 border-t border-[var(--border-subtle)] flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() =>
                          isEditing
                            ? setEditingPhotoId(null)
                            : openInlineEdit(photo)
                        }
                        className="font-deco text-[13px] tracking-[0.1em] text-[var(--text-secondary)] hover:text-[var(--accent-gold)] transition-colors cursor-pointer"
                      >
                        {isEditing ? "CLOSE EDIT" : "EDIT SERIES / SCORE"}
                      </button>

                      {!isConfirming ? (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(photo.id)}
                          className="font-deco text-[13px] tracking-[0.1em] text-[var(--text-secondary)] hover:text-red-400 transition-colors cursor-pointer"
                        >
                          DELETE
                        </button>
                      ) : (
                        <div className="flex items-center gap-2.5 font-deco text-[13px] tracking-[0.1em]">
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => handleDelete(photo)}
                            className="text-red-400 hover:text-red-300 disabled:opacity-50 cursor-pointer"
                          >
                            {isDeleting ? "..." : "CONFIRM"}
                          </button>
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => setConfirmDeleteId(null)}
                            className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                          >
                            CANCEL
                          </button>
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
