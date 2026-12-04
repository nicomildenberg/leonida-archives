"use client";

import { useEffect, useCallback, useMemo, useRef } from "react";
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
  const touchStartXRef = useRef<number | null>(null);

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

  // Related frames in the same series (internal slug only — no public labels)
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
  const hasMetadata = Boolean(
    photo.location?.trim() || photo.title?.trim() || photo.caption?.trim()
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={photo.title || `Frame ${frameNumber}`}
      onClick={onClose}
      onTouchStart={(e) => {
        touchStartXRef.current = e.touches[0]?.clientX ?? null;
      }}
      onTouchEnd={(e) => {
        if (touchStartXRef.current === null) return;
        const deltaX =
          (e.changedTouches[0]?.clientX ?? touchStartXRef.current) -
          touchStartXRef.current;
        touchStartXRef.current = null;
        if (Math.abs(deltaX) > 48) {
          if (deltaX > 0) goPrev();
          else goNext();
        }
      }}
      className="fixed inset-0 z-50 h-[100dvh] w-screen max-w-[100vw] overflow-hidden flex flex-col justify-between bg-[#0A0A0F]/95 backdrop-blur-xl text-[#FFF8EE]"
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

      {/* Top Bar: Counter on Left + Clean Close (X) Button on Right */}
      <div
        className="relative z-10 shrink-0 flex items-center justify-between px-4 md:px-10 pt-[max(12px,env(safe-area-inset-top))] pb-2 md:py-5"
        onClick={(e) => e.stopPropagation()}
      >
        <span className="font-deco text-[16px] md:text-[18px] tracking-[0.14em] text-[#FFE4B5]">
          {frameNumber} <span className="text-white/40">/</span> {totalFrames}
        </span>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close lightbox"
          className="inline-flex h-10 w-10 md:h-auto md:w-auto items-center justify-center gap-2 rounded-full md:rounded-lg border border-white/20 bg-[#0A0A0F]/75 md:bg-white/8 hover:bg-white/15 hover:border-[#F4A261]/60 md:px-3.5 md:py-1.5 font-deco text-[14px] tracking-[0.1em] text-[#FFF8EE] backdrop-blur-md transition-colors cursor-pointer"
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className="md:w-3.5 md:h-3.5"
          >
            <path d="M18 6 6 18" />
            <path d="m6 6 12 12" />
          </svg>
          <span className="hidden md:inline">CLOSE</span>
          <span className="hidden md:inline font-sans text-[11px] font-normal text-white/50">
            ESC
          </span>
        </button>
      </div>

      {/* Main Centered Uncropped Image Stage (zero overlap on mobile, gutter arrows on desktop) */}
      <div className="relative z-10 flex-1 min-h-0 min-w-0 w-full flex items-center justify-center px-3 md:px-24 py-1 md:py-2 overflow-hidden">
        {photos.length > 1 && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              goPrev();
            }}
            aria-label="Previous photo"
            className="hidden md:flex absolute left-8 z-10 h-11 w-11 items-center justify-center rounded-full border border-white/15 bg-[#0A0A0F]/65 hover:border-[#F4A261]/70 text-[#FFF8EE] backdrop-blur-md transition-colors cursor-pointer"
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
          className="relative flex self-stretch h-full w-full min-h-0 min-w-0 items-center justify-center"
          onClick={(e) => e.stopPropagation()}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            key={photo.id}
            src={photo.image_url}
            alt={photo.title || photo.location || `Leonida frame ${frameNumber}`}
            className="animate-lightbox-image max-h-[66dvh] sm:max-h-[72dvh] md:max-h-[75vh] w-auto max-w-full h-auto object-contain rounded-lg md:rounded-xl select-none shadow-[0_24px_80px_rgba(0,0,0,0.85)]"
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
            className="hidden md:flex absolute right-8 z-10 h-11 w-11 items-center justify-center rounded-full border border-white/15 bg-[#0A0A0F]/65 hover:border-[#F4A261]/70 text-[#FFF8EE] backdrop-blur-md transition-colors cursor-pointer"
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

      {/* Bottom Controls & Optional Metadata (Dedicated Mobile Prev/Next + Thumbnails Row) */}
      <div
        className="relative z-10 shrink-0 w-full px-4 md:px-10 pt-2 pb-[max(14px,env(safe-area-inset-bottom))] md:py-4 flex flex-col gap-2.5"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile Navigation + Series Thumbnails Row (non-overlapping, never clipped) */}
        {(photos.length > 1 || seriesFrames.length > 1) && (
          <div className="flex items-center justify-between md:justify-center gap-2.5 w-full min-w-0">
            {photos.length > 1 ? (
              <button
                type="button"
                onClick={goPrev}
                aria-label="Previous photo"
                className="md:hidden shrink-0 flex h-10 w-10 items-center justify-center rounded-full border border-white/20 bg-white/10 active:bg-white/20 text-[#FFF8EE] cursor-pointer"
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="m15 18-6-6 6-6" />
                </svg>
              </button>
            ) : (
              <span className="md:hidden w-10 shrink-0" />
            )}

            {seriesFrames.length > 1 ? (
              <div className="flex-1 md:flex-initial min-w-0 max-w-full flex items-center justify-center gap-1.5 sm:gap-2 overflow-x-auto py-1 px-1">
                {seriesFrames.map((item, idx) => {
                  const isCurrent = item.photo.id === photo.id;
                  return (
                    <button
                      key={item.photo.id}
                      type="button"
                      onClick={() => onChangeIndex(item.globalIndex)}
                      aria-label={`Frame ${idx + 1}`}
                      className={`relative h-10 w-12 md:h-12 md:w-16 shrink-0 p-0 overflow-hidden rounded-md border transition-all cursor-pointer ${
                        isCurrent
                          ? "border-[#FFB703] ring-2 ring-[#FFB703]/45 opacity-100"
                          : "border-white/15 opacity-55 hover:opacity-90"
                      }`}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={item.photo.image_url}
                        alt=""
                        className="block h-full w-full object-cover"
                      />
                    </button>
                  );
                })}
              </div>
            ) : (
              <span className="md:hidden font-deco text-[13px] tracking-[0.12em] text-white/55 truncate px-2">
                {photo.title?.trim() || photo.location?.trim() || ""}
              </span>
            )}

            {photos.length > 1 ? (
              <button
                type="button"
                onClick={goNext}
                aria-label="Next photo"
                className="md:hidden shrink-0 flex h-10 w-10 items-center justify-center rounded-full border border-white/20 bg-white/10 active:bg-white/20 text-[#FFF8EE] cursor-pointer"
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="m9 18 6-6-6-6" />
                </svg>
              </button>
            ) : (
              <span className="md:hidden w-10 shrink-0" />
            )}
          </div>
        )}

        {/* Optional Metadata Row (only shown when location, title, or caption exists — zero series tags) */}
        {hasMetadata && (
          <div
            className={`${
              seriesFrames.length > 1 ? "flex" : "hidden md:flex"
            } w-full border-t border-white/10 pt-2.5 flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5`}
          >
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
              {photo.location?.trim() && (
                <span className="font-deco text-[14px] md:text-[15px] tracking-[0.1em] text-[#FFE4B5]">
                  {photo.location}
                </span>
              )}
              {photo.title?.trim() && (
                <span className="text-[12px] md:text-[13px] font-medium text-white/90 truncate">
                  {photo.location?.trim() ? `— ${photo.title}` : photo.title}
                </span>
              )}
            </div>

            {photo.caption?.trim() && (
              <p className="text-[12px] md:text-[13px] text-white/70 sm:text-right max-w-[540px] leading-snug line-clamp-2">
                {photo.caption}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
