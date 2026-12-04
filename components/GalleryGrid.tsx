"use client";

import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import Link from "next/link";
import type { AspectRatio, Photo } from "@/types/database";
import { Lightbox } from "./Lightbox";

const GAP_PX = 20;

interface IndexedPhoto {
  photo: Photo;
  index: number;
  ratio: number;
}

interface MobileCardSpec {
  entry: IndexedPhoto;
  span2: boolean;
  aspectClass: string;
}

function fallbackRatioFor(aspect: AspectRatio): number {
  switch (aspect) {
    case "portrait":
      return 0.75;
    case "square":
      return 1;
    case "wide":
    default:
      return 16 / 9;
  }
}

function getTargetRowHeight(containerWidth: number): number {
  if (containerWidth < 560) return 195;
  if (containerWidth < 960) return 265;
  if (containerWidth < 1440) return 335;
  return 370;
}

/**
 * Packs mobile (< md) cards into a balanced 2-column grid where every row sums
 * to exactly 2 columns — zero orphan half-rows, zero squeezed trailing items,
 * and 100% edge-to-edge card fill.
 */
function computeMobileCards(items: IndexedPhoto[]): MobileCardSpec[] {
  const cards: MobileCardSpec[] = [];
  let i = 0;

  const isWide = (item: IndexedPhoto) => item.ratio > 1.15;

  // Count consecutive non-wide frames belonging to the same series starting at idx
  const countSeriesPortraitRun = (startIdx: number): number => {
    const slug = items[startIdx]?.photo.series_slug;
    if (!slug || (items[startIdx]?.photo.series_count ?? 1) <= 1) return 0;
    let count = 0;
    for (let k = startIdx; k < items.length; k++) {
      if (items[k].photo.series_slug !== slug || isWide(items[k])) break;
      count += 1;
    }
    return count;
  };

  while (i < items.length) {
    const current = items[i];

    // 1. Landscape / wide frame -> full 2-column width
    if (isWide(current)) {
      cards.push({
        entry: current,
        span2: true,
        aspectClass: "aspect-[16/9]",
      });
      i += 1;
      continue;
    }

    // 2. Cover of an odd-length portrait series (e.g. 5 Cheetah frames) ->
    //    promote cover to full-width hero so remaining (4) frames pair cleanly 2+2
    if (current.photo.is_series_cover) {
      const runLen = countSeriesPortraitRun(i);
      if (runLen >= 3 && runLen % 2 === 1) {
        cards.push({
          entry: current,
          span2: true,
          aspectClass: "aspect-[4/5]",
        });
        i += 1;
        continue;
      }
    }

    // 3. Pair two consecutive non-wide frames side-by-side (unless the second
    //    frame is itself an odd-length series cover that wants full width)
    const next = items[i + 1];
    const nextWantsFullWidthCover =
      next &&
      !isWide(next) &&
      Boolean(next.photo.is_series_cover) &&
      countSeriesPortraitRun(i + 1) >= 3 &&
      countSeriesPortraitRun(i + 1) % 2 === 1;

    if (next && !isWide(next) && !nextWantsFullWidthCover) {
      const bothSquare =
        current.ratio >= 0.92 &&
        current.ratio <= 1.15 &&
        next.ratio >= 0.92 &&
        next.ratio <= 1.15;
      const pairAspect = bothSquare ? "aspect-square" : "aspect-[4/5]";

      cards.push({
        entry: current,
        span2: false,
        aspectClass: pairAspect,
      });
      cards.push({
        entry: next,
        span2: false,
        aspectClass: pairAspect,
      });
      i += 2;
      continue;
    }

    // 4. Standalone odd portrait (before a wide card or last item in feed) ->
    //    expand to col-span-2 so no empty column ever appears beside it
    cards.push({
      entry: current,
      span2: true,
      aspectClass:
        current.ratio >= 0.92 && current.ratio <= 1.15
          ? "aspect-square"
          : "aspect-[4/5]",
    });
    i += 1;
  }

  return cards;
}

function computeJustifiedRows(
  items: IndexedPhoto[],
  containerWidth: number
): IndexedPhoto[][] {
  if (items.length === 0) return [];
  if (containerWidth <= 0) {
    return computeJustifiedRows(items, 1380);
  }

  const targetH = getTargetRowHeight(containerWidth);
  const rows: IndexedPhoto[][] = [];
  let currentRow: IndexedPhoto[] = [];
  let currentRatioSum = 0;

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const nextCount = currentRow.length + 1;
    const widthWithout =
      currentRow.length > 0
        ? currentRatioSum * targetH + (currentRow.length - 1) * GAP_PX
        : 0;
    const widthWith =
      (currentRatioSum + item.ratio) * targetH + (nextCount - 1) * GAP_PX;

    if (currentRow.length > 0 && widthWith >= containerWidth) {
      const diffWithout = Math.abs(containerWidth - widthWithout);
      const diffWith = Math.abs(containerWidth - widthWith);
      const heightIfAdded =
        (containerWidth - (nextCount - 1) * GAP_PX) /
        (currentRatioSum + item.ratio);

      if (diffWith <= diffWithout && heightIfAdded >= targetH * 0.68) {
        currentRow.push(item);
        rows.push(currentRow);
        currentRow = [];
        currentRatioSum = 0;
      } else {
        rows.push(currentRow);
        currentRow = [item];
        currentRatioSum = item.ratio;
      }
    } else {
      currentRow.push(item);
      currentRatioSum += item.ratio;
    }
  }

  if (currentRow.length > 0) {
    rows.push(currentRow);
  }

  if (rows.length >= 2) {
    const lastIdx = rows.length - 1;
    const prevRow = rows[lastIdx - 1];
    const lastRow = rows[lastIdx];

    const sumRatios = (r: IndexedPhoto[]) =>
      r.reduce((acc, x) => acc + x.ratio, 0);
    const rowHeight = (r: IndexedPhoto[]) =>
      (containerWidth - (r.length - 1) * GAP_PX) / sumRatios(r);

    const lastH = rowHeight(lastRow);

    if (lastH > targetH * 1.45 && prevRow.length >= 2) {
      const candidatePrev = prevRow.slice(0, -1);
      const candidateLast = [prevRow[prevRow.length - 1], ...lastRow];
      const newPrevH = rowHeight(candidatePrev);
      const newLastH = rowHeight(candidateLast);

      if (Math.max(newPrevH, newLastH) < lastH) {
        rows[lastIdx - 1] = candidatePrev;
        rows[lastIdx] = candidateLast;
      } else if (lastRow.length === 1) {
        const merged = [...prevRow, ...lastRow];
        if (rowHeight(merged) >= targetH * 0.58) {
          rows.splice(lastIdx - 1, 2, merged);
        }
      }
    }
  }

  return rows;
}

function RevealRow({
  children,
  className = "",
  style,
}: {
  children: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
}) {
  const rowRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = rowRef.current;
    if (!el) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setVisible(true);
            observer.disconnect();
            break;
          }
        }
      },
      { threshold: 0.06, rootMargin: "0px 0px -30px 0px" }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={rowRef}
      style={style}
      className={`transition-all duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none motion-reduce:opacity-100 motion-reduce:transform-none ${
        visible
          ? "opacity-100 translate-y-0 scale-100"
          : "opacity-0 translate-y-5 scale-[0.988]"
      } ${className}`}
    >
      {children}
    </div>
  );
}

export function GalleryGrid({ photos }: { photos: Photo[] }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState<number>(0);
  const [measuredRatios, setMeasuredRatios] = useState<Record<string, number>>(
    {}
  );
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;

    setContainerWidth(element.clientWidth);

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setContainerWidth(entry.contentRect.width);
      }
    });

    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const handleImageLoad = useCallback(
    (id: string, naturalWidth: number, naturalHeight: number) => {
      if (!naturalWidth || !naturalHeight) return;
      const actualRatio = naturalWidth / naturalHeight;
      setMeasuredRatios((prev) => {
        if (prev[id] && Math.abs(prev[id] - actualRatio) < 0.004) {
          return prev;
        }
        return { ...prev, [id]: actualRatio };
      });
    },
    []
  );

  const indexedPhotos: IndexedPhoto[] = useMemo(() => {
    return photos.map((photo, index) => {
      const dbRatio =
        photo.width && photo.height && photo.height > 0
          ? photo.width / photo.height
          : null;
      const ratio =
        measuredRatios[photo.id] ??
        dbRatio ??
        fallbackRatioFor(photo.aspect_ratio);

      return { photo, index, ratio };
    });
  }, [photos, measuredRatios]);

  const mobileCards = useMemo(
    () => computeMobileCards(indexedPhotos),
    [indexedPhotos]
  );

  const rows = useMemo(
    () => computeJustifiedRows(indexedPhotos, containerWidth),
    [indexedPhotos, containerWidth]
  );

  if (photos.length === 0) {
    return (
      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-8 py-24 text-center">
        <p className="font-deco text-[16px] tracking-[0.14em] text-[var(--accent-gold)]">
          00 SCREENSHOTS ARCHIVED
        </p>
        <p className="mt-2 font-deco text-[28px] tracking-[0.04em] text-[var(--heading-primary)]">
          NO PHOTOGRAPHS IN ARCHIVE YET
        </p>
        <p className="mt-2 text-[13px] text-[var(--text-secondary)]">
          Upload your Vice City &amp; Leonida captures via{" "}
          <Link
            href="/admin"
            className="text-[var(--accent-gold)] font-medium underline underline-offset-4 hover:opacity-80"
          >
            NICO (/admin)
          </Link>
          .
        </p>
      </div>
    );
  }

  return (
    <>
      {/* MOBILE GRID (< md): Balanced 2-col layout, 100% edge-to-edge object-cover, zero orphan gaps */}
      <div className="grid grid-cols-2 gap-3 w-full md:hidden">
        {mobileCards.map(({ entry, span2, aspectClass }) => {
          const badgeIndex = `#${String(entry.index + 1).padStart(2, "0")}`;
          const locationText = entry.photo.location?.trim();
          const isMultiSeries = (entry.photo.series_count ?? 1) > 1;
          const seriesLabel = entry.photo.series_name?.trim();

          return (
            <button
              key={`mob-${entry.photo.id}`}
              type="button"
              onClick={() => setActiveIndex(entry.index)}
              aria-label={
                entry.photo.title?.trim()
                  ? `Expand photograph ${badgeIndex}: ${entry.photo.title}`
                  : seriesLabel
                  ? `Expand ${seriesLabel} (${entry.photo.series_index}/${entry.photo.series_count})`
                  : `Expand photograph ${badgeIndex}`
              }
              className={`${
                span2 ? "col-span-2" : "col-span-1"
              } ${aspectClass} group relative block w-full p-0 m-0 border-0 overflow-hidden rounded-xl bg-[var(--tile-placeholder)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-gold)]`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={entry.photo.image_url}
                alt={
                  entry.photo.title?.trim() ||
                  seriesLabel ||
                  locationText ||
                  `Leonida screenshot ${badgeIndex}`
                }
                loading={entry.index < 6 ? "eager" : "lazy"}
                decoding="async"
                className="absolute inset-0 block w-full h-full object-cover select-none"
              />

              {/* Subtle inner border ring */}
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 rounded-xl ring-1 ring-inset ring-white/10"
              />

              {/* Series Cover Badge on Mobile: cleanly padded & truncated inside card bounds */}
              {isMultiSeries && seriesLabel && entry.photo.is_series_cover && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute top-2.5 left-2.5 max-w-[calc(100%-20px)] inline-flex items-center gap-1.5 overflow-hidden rounded-lg border border-white/15 bg-[#0A0A0F]/80 backdrop-blur-md px-2.5 py-1 font-deco text-[11px] leading-none tracking-[0.08em] text-[#FFE4B5]"
                >
                  <span className="min-w-0 truncate">{seriesLabel}</span>
                  <span className="shrink-0 text-white/60">
                    {entry.photo.series_index}/{entry.photo.series_count}
                  </span>
                </span>
              )}

              {/* Compact frame counter pill on companion frames of a multi-photo series */}
              {isMultiSeries && !entry.photo.is_series_cover && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute top-2 left-2 inline-flex items-center rounded-md border border-white/15 bg-[#0A0A0F]/75 backdrop-blur-md px-2 py-0.5 font-deco text-[10px] leading-none tracking-[0.08em] text-white/80"
                >
                  {entry.photo.series_index}/{entry.photo.series_count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* DESKTOP JUSTIFIED GRID (>= md): 100% intact */}
      <div
        ref={containerRef}
        className="spotlight-gallery hidden md:flex w-full flex-col"
        style={{ gap: `${GAP_PX}px` }}
      >
        {rows.map((row, rowIndex) => {
          const isSingleGalleryPhoto = photos.length === 1;

          return (
            <RevealRow
              key={`jrow-${rowIndex}`}
              className={`flex w-full items-start ${
                isSingleGalleryPhoto ? "justify-start" : ""
              }`}
              style={{ gap: `${GAP_PX}px` }}
            >
              {row.map((entry) => {
                const badgeIndex = `#${String(entry.index + 1).padStart(
                  2,
                  "0"
                )}`;
                const locationText = entry.photo.location?.trim();
                const isMultiSeries = (entry.photo.series_count ?? 1) > 1;
                const seriesLabel = entry.photo.series_name?.trim();

                return (
                  <button
                    key={entry.photo.id}
                    type="button"
                    onClick={() => setActiveIndex(entry.index)}
                    aria-label={
                      entry.photo.title?.trim()
                        ? `Expand photograph ${badgeIndex}: ${entry.photo.title}`
                        : seriesLabel
                        ? `Expand ${seriesLabel} (${entry.photo.series_index}/${entry.photo.series_count})`
                        : `Expand photograph ${badgeIndex}`
                    }
                    style={
                      isSingleGalleryPhoto
                        ? { maxWidth: `${Math.round(520 * entry.ratio)}px` }
                        : {
                            flexGrow: entry.ratio,
                            flexShrink: 1,
                            flexBasis: "0%",
                          }
                    }
                    className="spotlight-item group relative block p-0 m-0 border-0 overflow-hidden rounded-xl bg-[var(--tile-placeholder)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-gold)] cursor-zoom-in"
                  >
                    {/* Uncropped 100% original aspect ratio photograph */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={entry.photo.image_url}
                      alt={
                        entry.photo.title?.trim() ||
                        seriesLabel ||
                        locationText ||
                        `Leonida screenshot ${badgeIndex}`
                      }
                      loading={entry.index < 6 ? "eager" : "lazy"}
                      decoding="async"
                      onLoad={(e) =>
                        handleImageLoad(
                          entry.photo.id,
                          e.currentTarget.naturalWidth,
                          e.currentTarget.naturalHeight
                        )
                      }
                      className="block w-full h-auto transition-transform duration-500 ease-out group-hover:scale-[1.02]"
                    />

                    {/* Illuminated Spotlight Border on Hover */}
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 rounded-xl ring-1 ring-inset ring-white/8 transition-all duration-300 group-hover:ring-2 group-hover:ring-[var(--spotlight-ring)]"
                    />

                    {/* Discreet Series Cover / Continuity Badge (only when series has 2+ frames) */}
                    {isMultiSeries && seriesLabel && (
                      <span
                        aria-hidden="true"
                        className={`pointer-events-none absolute top-3 left-3 max-w-[calc(100%-24px)] inline-flex items-center gap-1.5 overflow-hidden rounded-lg border border-white/15 bg-[#0A0A0F]/80 backdrop-blur-md px-2.5 py-0.5 font-deco text-[12px] tracking-[0.09em] text-[#FFE4B5] transition-all duration-300 ease-out ${
                          entry.photo.is_series_cover
                            ? "opacity-90 group-hover:opacity-100"
                            : "opacity-0 -translate-y-1 group-hover:opacity-100 group-hover:translate-y-0"
                        }`}
                      >
                        <span className="min-w-0 truncate">{seriesLabel}</span>
                        <span className="shrink-0 text-white/55">
                          {entry.photo.series_index}/{entry.photo.series_count}
                        </span>
                      </span>
                    )}

                    {/* Optional discreet region label on bottom-left */}
                    {locationText && (
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute bottom-3 left-3 max-w-[calc(100%-64px)] inline-flex items-center gap-1.5 overflow-hidden rounded-lg border border-white/15 bg-[#0A0A0F]/80 backdrop-blur-md px-2.5 py-0.5 font-deco text-[13px] tracking-[0.09em] text-[#FFE4B5] opacity-0 translate-y-1 transition-all duration-300 ease-out group-hover:opacity-100 group-hover:translate-y-0"
                      >
                        <span className="min-w-0 truncate">{locationText}</span>
                      </span>
                    )}

                    {/* Minimalist Rockstar Media Kit Expand Viewfinder (↗) in bottom-right */}
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute bottom-3 right-3 flex h-8 w-8 items-center justify-center rounded-full border border-white/25 bg-[#0A0A0F]/80 backdrop-blur-md text-[13px] text-[#FFF8EE] opacity-0 translate-y-1 scale-95 transition-all duration-300 ease-out group-hover:opacity-100 group-hover:translate-y-0 group-hover:scale-100"
                    >
                      ↗
                    </span>
                  </button>
                );
              })}
            </RevealRow>
          );
        })}
      </div>

      <Lightbox
        photos={photos}
        activeIndex={activeIndex}
        onClose={() => setActiveIndex(null)}
        onChangeIndex={setActiveIndex}
      />
    </>
  );
}
