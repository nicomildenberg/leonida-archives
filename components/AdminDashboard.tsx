"use client";

import { useState, useRef, useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/utils/supabase/client";
import {
  compressImageToWebP,
  formatBytes,
  type CompressedImageResult,
} from "@/utils/compressImage";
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
  fallback?: boolean;
  reason?: string;
}

function extractStoragePath(imageUrl: string): string | null {
  const marker = "/storage/v1/object/public/photos/";
  const idx = imageUrl.indexOf(marker);
  if (idx === -1) return null;
  return decodeURIComponent(imageUrl.slice(idx + marker.length));
}

function normalizeSeriesSlug(raw: string): string | null {
  const cleaned = raw.trim().toLowerCase().replace(/\s+/g, "-");
  return cleaned.length > 0 ? cleaned : null;
}

async function requestAiScore(blob: Blob): Promise<CurationApiResult> {
  try {
    const formData = new FormData();
    formData.append("file", blob, "capture.webp");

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

  // Optional upload fields
  const [seriesTag, setSeriesTag] = useState("");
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

  // Inline manual curation editing state
  const [editingPhotoId, setEditingPhotoId] = useState<string | null>(null);
  const [editScore, setEditScore] = useState<number>(50);
  const [editSeries, setEditSeries] = useState<string>("");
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

  // Unique existing series tags for autocomplete & quick chips
  const existingSeries = useMemo(() => {
    const set = new Set<string>();
    for (const p of photos) {
      const tag = p.series_tag?.trim();
      if (tag) set.add(tag);
    }
    return Array.from(set).sort();
  }, [photos]);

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
    setSeriesTag("");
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
    const normalizedSeries = normalizeSeriesSlug(seriesTag);
    let fallbackNotice: string | undefined;

    try {
      for (let i = 0; i < queue.length; i++) {
        const item = queue[i];
        const stepPrefix =
          queue.length > 1 ? `[${i + 1}/${queue.length}] ` : "";

        // 1. Automatic Editorial Curation with Gemini 2.5 Flash
        setUploadProgress(`${stepPrefix}SCORING WITH GEMINI AI...`);
        const curation = await requestAiScore(item.blob);
        if (curation.fallback && curation.reason) {
          fallbackNotice = curation.reason;
        }

        // 2. Upload WebP to Supabase Storage
        setUploadProgress(
          `${stepPrefix}UPLOADING (AI ${curation.score})...`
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

        const trimmedTitle = title.trim();
        const itemTitle =
          trimmedTitle && queue.length > 1
            ? `${trimmedTitle} #${i + 1}`
            : trimmedTitle;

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
            series_tag: normalizedSeries,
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
          series_tag: inserted.series_tag ?? normalizedSeries,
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
          ? `1 CAPTURE PUBLISHED • AI SCORE ${avgScore}/100`
          : `${count} CAPTURES PUBLISHED • AVG AI SCORE ${avgScore}/100`,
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
    setEditingPhotoId(photo.id);
    setEditScore(photo.ai_score ?? 50);
    setEditSeries(photo.series_tag ?? "");
  };

  const handleSaveManualEdit = async (photoId: string) => {
    setSavingEditId(photoId);
    setFeedback(null);

    const clampedScore = Math.max(
      0,
      Math.min(100, Math.round(Number(editScore) || 0))
    );
    const cleanedSeries = normalizeSeriesSlug(editSeries);

    try {
      const supabase = createClient();
      const { error } = await supabase
        .from("photos")
        .update({
          ai_score: clampedScore,
          series_tag: cleanedSeries,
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
                series_tag: cleanedSeries,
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
      const curation = await requestAiScore(blob);

      if (curation.fallback && curation.reason) {
        setFeedback({
          type: "error",
          message: curation.reason,
        });
        return;
      }

      const supabase = createClient();
      const { error } = await supabase
        .from("photos")
        .update({ ai_score: curation.score })
        .eq("id", photo.id);

      if (error) throw new Error(error.message);

      setPhotos((prev) =>
        prev.map((item) =>
          item.id === photo.id ? { ...item, ai_score: curation.score } : item
        )
      );
      if (editingPhotoId === photo.id) {
        setEditScore(curation.score);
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
      {/* Shared datalist for series_tag autocomplete */}
      <datalist id="leonida-series-datalist">
        {existingSeries.map((tag) => (
          <option key={tag} value={tag} />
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
        {/* Left: Direct WebP + Gemini AI Curation Upload */}
        <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6">
          <div className="flex items-baseline justify-between">
            <h2 className="font-deco text-[22px] tracking-[0.05em] text-[var(--text-primary)]">
              UPLOAD CAPTURES
            </h2>
            <span className="font-deco text-[13px] tracking-[0.12em] text-[var(--accent-gold)]">
              GEMINI AI • WEBP
            </span>
          </div>
          <p className="mt-1 text-[13px] leading-relaxed text-[var(--text-secondary)]">
            Captures are compressed to WebP and automatically scored (0–100) by
            Gemini 3.5 Flash-Lite on upload.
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
                Single or batch • Auto-scored &amp; uncropped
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

            {/* Optional Series / Group Field with Autocomplete */}
            <div className="pt-1">
              <label
                htmlFor="photo-series-tag"
                className="block font-deco text-[14px] tracking-[0.1em] text-[var(--accent-gold)] mb-1.5"
              >
                SÉRIE / GRUPO{" "}
                <span className="opacity-65">(OPTIONAL — DISPLAYED TOGETHER)</span>
              </label>
              <input
                id="photo-series-tag"
                type="text"
                list="leonida-series-datalist"
                value={seriesTag}
                onChange={(e) => setSeriesTag(e.target.value)}
                placeholder="ex: carro-roxo, ocean-drive-sunset..."
                className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3.5 py-2 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/55 focus:border-[var(--accent-gold)] focus:outline-none transition-colors"
              />

              {existingSeries.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {existingSeries.map((tag) => {
                    const active = normalizeSeriesSlug(seriesTag) === tag;
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => setSeriesTag(active ? "" : tag)}
                        className={`rounded border px-2.5 py-0.5 font-deco text-[12px] tracking-[0.09em] transition-colors cursor-pointer ${
                          active
                            ? "border-[var(--accent-gold)] bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                            : "border-[var(--border-subtle)] bg-[var(--bg-primary)]/45 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        #{tag}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Optional Region / MapGenie Filter Chips */}
            <div>
              <label
                htmlFor="photo-location"
                className="block font-deco text-[14px] tracking-[0.1em] text-[var(--accent-gold)] mb-1.5"
              >
                LEONIDA REGION{" "}
                <span className="opacity-65">(OPTIONAL)</span>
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

        {/* Right: Logged Frames with AI Score, Views Count & Manual Curation Editor */}
        <section>
          <div className="flex flex-wrap items-baseline justify-between gap-2 mb-5">
            <h2 className="font-deco text-[22px] tracking-[0.05em] text-[var(--text-primary)]">
              LOGGED FRAMES
            </h2>
            <span className="text-[12px] text-[var(--text-secondary)]">
              Ranked publicly by{" "}
              <code className="rounded bg-[var(--bg-surface)] px-1.5 py-0.5 text-[11px] text-[var(--text-primary)]">
                ai_score + (views × 2)
              </code>{" "}
              &amp; grouped by series
            </span>
          </div>

          {photos.length === 0 ? (
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-8 py-16 text-center">
              <p className="font-deco text-[16px] tracking-[0.12em] text-[var(--accent-gold)]">
                NO FRAMES LOGGED YET — DROP CAPTURES ON THE LEFT
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
              {photos.map((photo, index) => {
                const isConfirming = confirmDeleteId === photo.id;
                const isDeleting = deletingId === photo.id;
                const isEditing = editingPhotoId === photo.id;
                const isSavingEdit = savingEditId === photo.id;
                const isRescoring = rescoringId === photo.id;

                const frameNum = `#${String(index + 1).padStart(2, "0")}`;
                const effectiveScore =
                  (photo.ai_score ?? 50) + (photo.views_count ?? 0) * 2;

                return (
                  <article
                    key={photo.id}
                    className="flex flex-col justify-between overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
                  >
                    <div>
                      <div className="relative w-full bg-[var(--bg-primary)]">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={photo.image_url}
                          alt={photo.title || `Frame ${frameNum}`}
                          loading="lazy"
                          className="block w-full h-auto max-h-[240px] object-contain mx-auto"
                        />

                        {/* Top-left Series Pill */}
                        {photo.series_tag && (
                          <span className="absolute top-2.5 left-2.5 rounded-md border border-white/15 bg-[#09080E]/85 backdrop-blur-md px-2 py-0.5 font-deco text-[12px] tracking-[0.09em] text-[#FFE4B5]">
                            #{photo.series_tag}
                          </span>
                        )}

                        {/* Bottom-left discrete Curation + Clicks HUD */}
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

                      {/* Optional Metadata Summary */}
                      {(photo.title?.trim() || photo.location?.trim()) && (
                        <div className="px-3.5 pt-3 flex items-baseline justify-between gap-2">
                          {photo.title?.trim() ? (
                            <h3 className="text-[13px] font-medium text-[var(--text-primary)] line-clamp-1">
                              {photo.title}
                            </h3>
                          ) : (
                            <span />
                          )}
                          {photo.location?.trim() && (
                            <span className="font-deco text-[12px] tracking-[0.08em] text-[var(--text-secondary)] shrink-0">
                              {photo.location}
                            </span>
                          )}
                        </div>
                      )}

                      {/* Inline Manual Curation Editor */}
                      {isEditing && (
                        <div className="mx-3.5 mt-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-primary)]/75 p-3 space-y-2.5">
                          <div className="grid grid-cols-[90px_1fr] gap-2.5">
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
                                SÉRIE / GRUPO
                              </label>
                              <input
                                type="text"
                                list="leonida-series-datalist"
                                value={editSeries}
                                onChange={(e) => setEditSeries(e.target.value)}
                                placeholder="ex: carro-roxo"
                                className="w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/55 focus:border-[var(--accent-gold)] focus:outline-none"
                              />
                            </div>
                          </div>

                          <div className="flex items-center justify-between pt-1">
                            <button
                              type="button"
                              disabled={isRescoring}
                              onClick={() => handleRescoreExisting(photo)}
                              className="font-deco text-[12px] tracking-[0.09em] text-[var(--accent-gold)] hover:opacity-80 disabled:opacity-45 cursor-pointer"
                            >
                              {isRescoring ? "SCORING..." : "↻ GEMINI SCORE"}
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
                        {isEditing ? "CLOSE EDIT" : "EDIT SCORE / SERIES"}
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
