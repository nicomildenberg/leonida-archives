"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/utils/supabase/client";

export function AdminLogin() {
  const router = useRouter();
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setNotice(null);

    const supabase = createClient();

    if (mode === "signin") {
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (signInError) {
        setError(signInError.message);
        setLoading(false);
        return;
      }

      router.refresh();
      return;
    }

    const { data, error: signUpError } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: {
        emailRedirectTo: `${window.location.origin}/auth/callback`,
      },
    });

    if (signUpError) {
      setError(signUpError.message);
      setLoading(false);
      return;
    }

    if (data.session) {
      router.refresh();
    } else {
      setNotice(
        "Account created. Check your inbox to confirm your email, then sign in."
      );
      setMode("signin");
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-[420px] pt-12 pb-24">
      <span className="inline-flex items-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1 font-deco text-[13px] tracking-[0.14em] text-[var(--accent-gold-bright)]">
        CURATOR ACCESS
      </span>

      <h2 className="mt-4 font-deco text-5xl tracking-[0.03em] leading-none text-[var(--heading-primary)]">
        {mode === "signin" ? "ADMIN SIGN IN" : "CREATE ACCOUNT"}
      </h2>
      <p className="mt-2.5 text-[13px] leading-relaxed text-[var(--text-secondary)]">
        Authenticate to drop in-game captures, auto-compress to WebP, and
        publish across the Leonida archive.
      </p>

      <form onSubmit={handleSubmit} className="mt-8 space-y-4">
        <div>
          <label
            htmlFor="admin-email"
            className="block font-deco text-[14px] tracking-[0.12em] text-[var(--accent-gold)] mb-1.5"
          >
            EMAIL ADDRESS
          </label>
          <input
            id="admin-email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="nicolas@example.com"
            className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/55 focus:border-[var(--accent-gold)] focus:outline-none transition-colors"
          />
        </div>

        <div>
          <label
            htmlFor="admin-password"
            className="block font-deco text-[14px] tracking-[0.12em] text-[var(--accent-gold)] mb-1.5"
          >
            PASSWORD
          </label>
          <input
            id="admin-password"
            type="password"
            required
            minLength={6}
            autoComplete={
              mode === "signin" ? "current-password" : "new-password"
            }
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
            className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/55 focus:border-[var(--accent-gold)] focus:outline-none transition-colors"
          />
        </div>

        {error && (
          <div className="rounded-md border border-red-400/40 bg-red-500/10 px-3.5 py-2.5 text-[13px] text-red-300">
            {error}
          </div>
        )}

        {notice && (
          <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-[13px] text-[var(--text-primary)]">
            {notice}
          </div>
        )}

        <button
          type="submit"
          disabled={loading}
          className="w-full rounded-md bg-[var(--accent-gold)] hover:bg-[var(--accent-gold-bright)] px-4 py-2.5 font-deco text-[17px] tracking-[0.1em] text-[#160D1C] disabled:opacity-50 transition-colors cursor-pointer"
        >
          {loading
            ? "PLEASE WAIT..."
            : mode === "signin"
            ? "SIGN IN"
            : "CREATE ACCOUNT"}
        </button>
      </form>

      <div className="mt-6 pt-5 border-t border-[var(--border-subtle)] text-[13px] text-[var(--text-secondary)]">
        {mode === "signin" ? (
          <span>
            First time setting up?{" "}
            <button
              type="button"
              onClick={() => {
                setMode("signup");
                setError(null);
                setNotice(null);
              }}
              className="text-[var(--accent-gold-bright)] font-medium underline underline-offset-4 cursor-pointer"
            >
              Create admin account
            </button>
          </span>
        ) : (
          <span>
            Already registered?{" "}
            <button
              type="button"
              onClick={() => {
                setMode("signin");
                setError(null);
                setNotice(null);
              }}
              className="text-[var(--accent-gold-bright)] font-medium underline underline-offset-4 cursor-pointer"
            >
              Back to Sign In
            </button>
          </span>
        )}
      </div>
    </div>
  );
}
