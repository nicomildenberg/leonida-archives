"use client";

import { useEffect, useRef } from "react";

const INTERACTIVE_SELECTOR =
  'a, button, [role="button"], label[for], input[type="submit"], summary';

export function CustomCursor() {
  const dotRef = useRef<HTMLDivElement>(null);
  const ringRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const mediaQuery = window.matchMedia("(pointer: fine)");
    if (!mediaQuery.matches) return;

    document.documentElement.classList.add("cursor-reticle-active");

    let targetX = -100;
    let targetY = -100;
    let ringX = -100;
    let ringY = -100;
    let currentScale = 1;
    let isVisible = false;
    let isHoveringInteractive = false;
    let rafId = 0;

    const syncVisibilityAndAccent = () => {
      const ringEl = ringRef.current;
      const dotEl = dotRef.current;
      if (!ringEl || !dotEl) return;

      const opacity = isVisible ? "1" : "0";
      dotEl.style.opacity = opacity;
      ringEl.style.opacity = opacity;

      if (isHoveringInteractive) {
        ringEl.dataset.active = "true";
      } else {
        delete ringEl.dataset.active;
      }
    };

    const onMouseMove = (e: MouseEvent) => {
      targetX = e.clientX;
      targetY = e.clientY;

      if (!isVisible) {
        ringX = targetX;
        ringY = targetY;
        isVisible = true;
      }

      if (dotRef.current) {
        dotRef.current.style.transform = `translate3d(${targetX}px, ${targetY}px, 0) translate(-50%, -50%)`;
      }

      const targetEl = e.target as Element | null;
      const nextInteractive = Boolean(
        targetEl?.closest?.(INTERACTIVE_SELECTOR)
      );
      if (nextInteractive !== isHoveringInteractive) {
        isHoveringInteractive = nextInteractive;
      }
      syncVisibilityAndAccent();
    };

    const onMouseLeave = () => {
      isVisible = false;
      syncVisibilityAndAccent();
    };

    const animate = () => {
      const posLerp = 0.18;
      const scaleLerp = 0.2;
      const targetScale = isHoveringInteractive ? 1.5 : 1;

      ringX += (targetX - ringX) * posLerp;
      ringY += (targetY - ringY) * posLerp;
      currentScale += (targetScale - currentScale) * scaleLerp;

      if (ringRef.current) {
        ringRef.current.style.transform = `translate3d(${ringX.toFixed(
          2
        )}px, ${ringY.toFixed(2)}px, 0) translate(-50%, -50%) scale(${currentScale.toFixed(
          3
        )})`;
      }

      rafId = window.requestAnimationFrame(animate);
    };

    window.addEventListener("mousemove", onMouseMove, { passive: true });
    document.addEventListener("mouseleave", onMouseLeave);
    rafId = window.requestAnimationFrame(animate);

    return () => {
      document.documentElement.classList.remove("cursor-reticle-active");
      window.removeEventListener("mousemove", onMouseMove);
      document.removeEventListener("mouseleave", onMouseLeave);
      window.cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <>
      {/* 5px solid white center dot (instant, mix-blend-difference) */}
      <div
        ref={dotRef}
        aria-hidden="true"
        style={{ opacity: 0 }}
        className="custom-cursor-only pointer-events-none fixed top-0 left-0 z-[110] h-[5px] w-[5px] rounded-full bg-white mix-blend-difference transition-opacity duration-150 will-change-transform"
      />

      {/* 32px smooth lerp reticle ring (expands 1.5x + #FFB703 warm glow on hover) */}
      <div
        ref={ringRef}
        aria-hidden="true"
        style={{ opacity: 0 }}
        className="custom-cursor-only custom-reticle-ring pointer-events-none fixed top-0 left-0 z-[109] h-[32px] w-[32px] rounded-full will-change-transform"
      />
    </>
  );
}
