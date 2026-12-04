"use client";

import { useEffect, useCallback, useState, useMemo } from "react";
import { createClient } from "@/utils/supabase/client";
import type { Photo } from "@/types/database";

interface LightboxProps {
  photos: Photo[];
  activeIndex: number | null;
  onClose: () => void;
  onChangeIndex: (index: number) => void;
}

export function Lightbox({
  photos,
  activeIndex,
  onClose,
  onChangeIndex,
}: LightboxProps) {
  const isOpen = activeIndex !== null && photos[activeIndex] !== undefined;
  const [downloading, setDownloading] = useState(false);

  const goPrev = useCallback(() => {
    if (activeIndex === null || photos.length <= 1) return;
    onChangeIndex((activeIndex - 1 + photos.length) % photos.length);
  }, [activeIndex, photos.length, onChangeIndex]);

  const goNext = useCallback(() => {
    if (activeIndex === null || photos.length <= 1) return;
    onChangeIndex((activeIndex + 1) % photos.length);
  }, [activeIndex, photos.length, onChangeIndex]);

  useEffect(() => {
    if (!isOpen) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      } else if (event.key === "ArrowLeft") {
        goPrev();
      } else if (event.key === "ArrowRight") {
        goNext();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, onClose, goPrev, goNext]);

  const activePhoto =
    isOpen && activeIndex !== null ? photos[activeIndex] ?? null : null;
  const activePhotoId = activePhoto?.id ?? null;

  // All frames belonging to the same series (when 2+ frames share series_slug)
  const seriesFrames = useMemo(() => {
    const slug = activePhoto?.series_slug;
    if (!slug) return [];
    const matches: { photo: Photo; globalIndex: number }[] = [];
    for (let i = 0; i < photos.length; i++) {
      if (photos[i].series_slug === slug) {
        matches.push({ photo: photos[i], globalIndex: i });
      }
    }
    return matches.length > 1 ? matches : [];
  }, [activePhoto?.series_slug, photos]);

  // Increment photo views in background once per browser session per photo
  useEffect(() => {
    if (!activePhotoId) return;

    const storageKey = "leonida_viewed_photos";
    try {
      const raw = sessionStorage.getItem(storageKey);
      const seen: string[] = raw ? JSON.parse(raw) : [];
      if (seen.includes(activePhotoId)) return;

      seen.push(activePhotoId);
      sessionStorage.setItem(storageKey, JSON.stringify(seen));
    } catch {
      // Proceed even if sessionStorage is unavailable
    }

    const supabase = createClient();
    void supabase.rpc("increment_photo_views", { photo_id: activePhotoId });
  }, [activePhotoId]);

  if (!isOpen || activeIndex === null || !activePhoto) return null;

  const photo = activePhoto;
  const frameNumber = String(activeIndex + 1).padStart(2, "0");
  const totalFrames = String(photos.length).padStart(2, "0");

  const handleDownloadOriginal = async () => {
    if (downloading) return;
    setDownloading(true);
    try {
      const response = await fetch(photo.image_url);
      const blob = await response.blob();
      const blobUrl = URL.createObjectURL(blob);
      const ext = blob.type.includes("png")
        ? "png"
        : blob.type.includes("jpeg")
        ? "jpg"
        : "webp";
      const slug = photo.title?.trim()
        ? photo.title
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-")
        : photo.series_slug
        ? `${photo.series_slug}-${frameNumber}`
        : `leonida-${frameNumber}`;

      const link = document.createElement("a");
      link.href = blobUrl;
      link.download = `${slug}.${ext}`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(blobUrl);
    } catch {
      window.open(photo.image_url, "_blank", "noopener,noreferrer");
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={photo.title || photo.series_name || `Frame ${frameNumber}`}
      className="fixed inset-0 z-50 overflow-hidden flex flex-col justify-between bg-[#0A0A0F]/95 backdrop-blur-xl text-[#FFF8EE]"
      onClick={onClose}
    >
      {/* Dynamic Ambient Backlight */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        key={`ambient-${photo.id}`}
        src={photo.image_url}
        alt=""
        aria-hidden="true"
        className="pointer-events-none select-none absolute inset-0 h-full w-full object-cover blur-3xl opacity-20 scale-110 transition-all duration-700"
      />

      {/* Top Media Kit Bar */}
      <div
        className="relative z-10 flex items-center justify-between px-6 md:px-10 py-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3">
          <span className="font-deco text-[18px] tracking-[0.14em] text-[#FFE4B5]">
            {frameNumber} <span className="text-white/40">/</span> {totalFrames}
          </span>

          {seriesFrames.length > 1 && photo.series_name && (
            <span className="rounded-lg border border-white/15 bg-white/8 px-2.5 py-0.5 font-deco text-[13px] tracking-[0.1em] text-[#FFE4B5]">
              {photo.series_name}{" "}
              <span className="text-white/55">
                • {photo.series_index}/{seriesFrames.length}
              </span>
            </span>
          )}
        </div>

        {/* Download Original + Close */}
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={handleDownloadOriginal}
            disabled={downloading}
            aria-label="Download original image"
            className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-white/8 hover:bg-white/15 hover:border-[#F4A261]/60 px-3.5 py-1.5 font-deco text-[14px] tracking-[0.1em] text-[#FFF8EE] disabled:opacity-50 transition-colors cursor-pointer"
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="7 10 12 15 17 10" />
              <line x1="12" x2="12" y1="15" y2="3" />
            </svg>
            <span>{downloading ? "SAVING..." : "DOWNLOAD"}</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close lightbox (ESC)"
            className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-white/8 hover:bg-white/15 hover:border-[#F4A261]/60 px-3.5 py-1.5 font-deco text-[14px] tracking-[0.1em] text-[#FFF8EE] transition-colors cursor-pointer"
          >
            <span>CLOSE</span>
            <span className="font-sans text-[11px] font-normal text-white/50">
              ESC
            </span>
          </button>
        </div>
      </div>

      {/* Main Centered Uncropped Image */}
      <div className="relative z-10 flex-1 flex items-center justify-center px-4 sm:px-20 min-h-0">
        {photos.length > 1 && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              goPrev();
            }}
            aria-label="Previous photo"
            className="absolute left-3 sm:left-8 z-10 flex h-11 w-11 items-center justify-center rounded-full border border-white/15 bg-[#0A0A0F]/65 hover:border-[#F4A261]/70 text-[#FFF8EE] backdrop-blur-md transition-colors cursor-pointer"
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="m15 18-6-6 6-6" />
            </svg>
          </button>
        )}

        <div
          className="relative flex items-center justify-center max-h-full max-w-full"
          onClick={(e) => e.stopPropagation()}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            key={photo.id}
            src={photo.image_url}
            alt={
              photo.title ||
              photo.series_name ||
              photo.location ||
              `Leonida frame ${frameNumber}`
            }
            className={`animate-lightbox-image ${
              seriesFrames.length > 1 ? "max-h-[70vh]" : "max-h-[78vh]"
            } max-w-[92vw] sm:max-w-[85vw] w-auto h-auto object-contain rounded-xl select-none shadow-[0_28px_90px_rgba(0,0,0,0.85)]`}
          />
        </div>

        {photos.length > 1 && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              goNext();
            }}
            aria-label="Next photo"
            className="absolute right-3 sm:right-8 z-10 flex h-11 w-11 items-center justify-center rounded-full border border-white/15 bg-[#0A0A0F]/65 hover:border-[#F4A261]/70 text-[#FFF8EE] backdrop-blur-md transition-colors cursor-pointer"
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="m9 18 6-6-6-6" />
            </svg>
          </button>
        )}
      </div>

      {/* Discrete Bottom Metadata + Interactive Series Carousel */}
      <div
        className="relative z-10 px-6 md:px-10 py-4 flex flex-col gap-3"
        onClick={(e) => e.stopPropagation()}
      >
        {seriesFrames.length > 1 && (
          <div className="flex items-center justify-center gap-2 overflow-x-auto py-1">
            {seriesFrames.map((item, idx) => {
              const isCurrent = item.photo.id === photo.id;
              return (
                <button
                  key={item.photo.id}
                  type="button"
                  onClick={() => onChangeIndex(item.globalIndex)}
                  aria-label={`View series frame ${idx + 1} of ${
                    seriesFrames.length
                  }`}
                  className={`relative h-12 w-16 shrink-0 overflow-hidden rounded-md border transition-all cursor-pointer ${
                    isCurrent
                      ? "border-[#FFB703] ring-2 ring-[#FFB703]/45 scale-105 opacity-100"
                      : "border-white/15 opacity-55 hover:opacity-90"
                  }`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={item.photo.image_url}
                    alt=""
                    className="h-full w-full object-cover"
                  />
                </button>
              );
            })}
          </div>
        )}

        <div className="w-full border-t border-white/10 pt-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {photo.location?.trim() && (
              <span className="font-deco text-[15px] tracking-[0.1em] text-[#FFE4B5]">
                {photo.location}
              </span>
            )}
            {photo.title?.trim() && (
              <span className="text-[13px] font-medium text-white/90">
                {photo.location?.trim() ? `— ${photo.title}` : photo.title}
              </span>
            )}
            {!photo.location?.trim() &&
              !photo.title?.trim() &&
              photo.series_name?.trim() && (
                <span className="font-deco text-[14px] tracking-[0.12em] text-white/75">
                  {photo.series_name}
                </span>
              )}
            {!photo.location?.trim() &&
              !photo.title?.trim() &&
              !photo.series_name?.trim() && (
                <span className="font-deco text-[14px] tracking-[0.12em] text-white/50">
                  {"STATE OF LEONIDA // SCREENSHOT"}
                </span>
              )}
          </div>

          {photo.caption?.trim() && (
            <p className="text-[13px] text-white/70 sm:text-right max-w-[540px] leading-relaxed">
              {photo.caption}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
