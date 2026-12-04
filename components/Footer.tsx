"use client";

export function Footer() {
  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <footer className="w-full px-4 sm:px-5 md:px-8 pt-12 md:pt-16 pb-8 md:pb-10">
      <div className="border-t border-[var(--border-subtle)] pt-6 flex items-center justify-between gap-4">
        <span className="font-deco text-[15px] tracking-[0.14em] text-[var(--text-secondary)]">
          {"STATE OF LEONIDA // ARCHIVE"}
        </span>

        <button
          type="button"
          onClick={scrollToTop}
          aria-label="Back to top"
          className="inline-flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--accent-gold)] px-3 py-1.5 font-deco text-[13px] tracking-[0.1em] text-[var(--text-primary)] transition-colors cursor-pointer"
        >
          <span>TOP</span>
          <span className="text-[13px] leading-none text-[var(--accent-gold)]">
            ↑
          </span>
        </button>
      </div>
    </footer>
  );
}
