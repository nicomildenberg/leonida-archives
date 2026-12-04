"use client";

import Link from "next/link";
import { ThemeToggle } from "./ThemeToggle";

export function Header() {
  return (
    <header className="mx-4 sm:mx-5 md:mx-8 mt-3.5 md:mt-5">
      <div className="leonida-poster-box relative overflow-hidden rounded-2xl py-5 sm:py-7 md:py-14 px-5 sm:px-7 md:px-12 flex flex-col justify-between min-h-[164px] sm:min-h-[210px] md:min-h-[380px]">
        {/* Crisp Rockstar Palm Silhouette layered over the vibrant sunset gradient */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/images/palms-bg.svg"
          alt=""
          aria-hidden="true"
          className="pointer-events-none select-none absolute inset-0 h-full w-full object-cover object-bottom opacity-35 mix-blend-multiply"
        />

        {/* Subtle warm horizon depth */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-20 md:h-28 bg-gradient-to-t from-black/15 to-transparent"
        />

        {/* Top Bar: 2-item space-between on mobile (< md), 3-column grid on desktop (>= md) */}
        <div className="relative z-10 flex items-center justify-between md:grid md:grid-cols-3 md:gap-2 w-full text-white">
          {/* Left: "YO BITCH" */}
          <div className="flex items-center justify-start">
            <Link
              href="/"
              className="font-deco text-[15px] sm:text-[18px] md:text-[19px] leading-none tracking-[0.08em] text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.28)] hover:opacity-80 transition-opacity"
            >
              YO BITCH
            </Link>
          </div>

          {/* Right on mobile / Center on desktop: Subtle "Nico" signature linking to /admin */}
          <div className="flex items-center justify-end md:justify-center">
            <Link
              href="/admin"
              aria-label="Nico — Admin"
              className="inline-flex items-center justify-center opacity-85 hover:opacity-100 transition-opacity"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/images/nico-signature.png"
                alt="Nico"
                className="h-[18px] sm:h-5 md:h-6 w-auto object-contain select-none drop-shadow-[0_2px_8px_rgba(0,0,0,0.25)]"
              />
            </Link>
          </div>

          {/* Right (Desktop >= md only): "STATE OF LEONIDA" + Theme Toggle */}
          <div className="hidden md:flex items-center justify-end gap-3.5">
            <span className="font-deco text-[14px] sm:text-[16px] tracking-[0.16em] text-white/92 drop-shadow-[0_2px_8px_rgba(0,0,0,0.28)]">
              STATE OF LEONIDA
            </span>
            <div className="[&_button]:text-white [&_button:hover]:text-[#FFE4B5]">
              <ThemeToggle />
            </div>
          </div>
        </div>

        {/* Bottom Poster Row: Monumental Title on Left + Cutout Transparent "VI" Logo on Right */}
        <div className="relative z-10 mt-6 sm:mt-10 md:mt-20 flex flex-row items-end justify-between gap-3 md:gap-6">
          <h1 className="leonida-poster-title font-deco text-[38px] sm:text-6xl md:text-8xl lg:text-9xl tracking-[0.02em] leading-[0.88] inline-block">
            LEONIDA ARCHIVES
          </h1>

          {/* Transparent Cutout "VI" Logo with Palms */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/images/gta6-vi-logo.webp"
            alt="VI"
            className="h-12 sm:h-16 md:h-28 w-auto object-contain shrink-0 select-none pointer-events-none opacity-95 mix-blend-screen"
          />
        </div>
      </div>
    </header>
  );
}
