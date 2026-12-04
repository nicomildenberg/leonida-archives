import fs from "node:fs";
import path from "node:path";

function loadLocalEnv() {
  const envPath = path.resolve(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return {};
  const raw = fs.readFileSync(envPath, "utf8");
  const entries = {};
  for (const line of raw.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
    const idx = trimmed.indexOf("=");
    const key = trimmed.slice(0, idx).trim();
    const val = trimmed
      .slice(idx + 1)
      .trim()
      .replace(/^['"`]+|['"`]+$/g, "");
    entries[key] = val;
  }
  return entries;
}

function toSeriesSlug(value) {
  if (!value) return null;
  const slug = String(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return slug.length > 0 ? slug : null;
}

function formatSlugAsTitle(slug) {
  return slug
    .split("-")
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

function buildPrompt(existingSeriesList, titleHint) {
  const catalogBlock =
    existingSeriesList.length === 0
      ? "EXISTING SERIES IN ARCHIVE: (none yet — create the first canonical series_slug and series_name for this subject)."
      : [
          "EXISTING SERIES IN ARCHIVE (check EVERY entry carefully before creating a new series):",
          ...existingSeriesList.map((s) => {
            const clueText =
              s.clues.length > 0
                ? ` | visual clues: ${s.clues.slice(0, 3).join(" ; ")}`
                : "";
            return `- slug: "${s.slug}" | name: "${s.name}" (${s.count} frame${
              s.count === 1 ? "" : "s"
            })${clueText}`;
          }),
        ].join("\n");

  const hint = titleHint?.trim()
    ? `\nUploader optional title/note for this frame: "${titleHint.trim()}"`
    : "";

  return `You are an elite editorial photography art director AND visual continuity supervisor curating an in-game photography archive of Grand Theft Auto VI (State of Leonida / Vice City).

TASK 1 — EDITORIAL SCORE (0 to 100):
Evaluate this photograph from 0 to 100 based on:
1. Framing, rule of thirds, silhouette clarity, foreground depth, and visual balance
2. Lighting quality (golden hour, neon reflections, volumetric haze, shadow contrast)
3. Color harmony and tonal richness
4. Cinematic storytelling and sense of place
Be discerning across the 0-100 scale (casual shots: 45-62, strong editorial shots: 68-84, extraordinary museum-grade frames: 85-98).

TASK 2 — SERIES / SHOOT GROUPING (CONTINUITY):
${catalogBlock}${hint}

Decide whether this photograph belongs to one of the EXISTING SERIES above or starts a NEW series:
- STRICT ANTI-FALSE-MERGE RULE: NEVER merge different vehicle types just because they share a color! For example, a purple motorcycle and a purple/pink sports car are DIFFERENT vehicles and MUST NOT share a series. Similarly, NEVER merge solo shots of different protagonists (e.g. Jason vs. Lucia) unless they share the exact same vehicle or exact same room/location shoot.
- PRIORITY 1 (Exact Same Vehicle Build): Compare exact vehicle category + body lines + livery/paint pattern + wheel design (e.g., an 80s Testarossa / Cheetah Classic wedge supercar with purple-and-pink stripes and white 5-spoke star rims). If a photo shows THAT EXACT SAME car — whether full-body, with a character leaning out its window, or a tight close-up of its fender/5-spoke rim behind foliage — you MUST assign that existing car series's exact "series_slug" and "series_name"!
- PRIORITY 2 (Exact Same Protagonist Shoot): Only when the frame is NOT part of an existing car build series, check if it features the exact same character & outfit (e.g., two solo frames of Jason wearing a black beanie and white t-shirt). If so, reuse that character series's exact "series_slug" and "series_name".
- NEW SERIES: Whenever the frame depicts a distinct vehicle, a distinct solo protagonist, or a standalone scene not matching Priorities 1-2 above, create a concise kebab-case "series_slug" (2-4 words, e.g. "cheetah-classic-magenta", "jason-leonida", "sliders-drift-sedan") and a clean editorial "series_name" (2-4 words, Title Case). Named after the primary vehicle build if a hero car is featured, or the character/scene otherwise.

TASK 3 — VISUAL FINGERPRINT ("ai_summary"):
Write 1 concise sentence in English listing concrete visual identifiers (exact car style, paint colors, wheel design, decals, character & outfit, lighting/environment) so future close-up angles of this subject can be matched reliably.

Return ONLY valid JSON matching the schema.`;
}

async function curateWithGemini(apiKey, base64Image, existingSeriesList, titleHint) {
  const promptText = buildPrompt(existingSeriesList, titleHint);
  const models = ["gemini-3.5-flash-lite", "gemini-3.5-flash", "gemini-3.8-flash"];

  for (const model of models) {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
        apiKey
      )}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: promptText },
                { inlineData: { mimeType: "image/webp", data: base64Image } },
              ],
            },
          ],
          generationConfig: {
            temperature: 0.15,
            responseMimeType: "application/json",
            responseSchema: {
              type: "OBJECT",
              properties: {
                score: { type: "INTEGER" },
                matched_existing: { type: "BOOLEAN" },
                series_slug: { type: "STRING" },
                series_name: { type: "STRING" },
                ai_summary: { type: "STRING" },
              },
              required: [
                "score",
                "matched_existing",
                "series_slug",
                "series_name",
                "ai_summary",
              ],
            },
          },
        }),
      }
    );

    if (!res.ok) continue;
    const payload = await res.json();
    const parts = payload?.candidates?.[0]?.content?.parts ?? [];
    const answerPart =
      parts.find((p) => !p.thought && typeof p.text === "string") ?? parts[0];
    const parsed = JSON.parse(answerPart.text);
    return {
      score: Math.max(0, Math.min(100, Math.round(Number(parsed.score) || 50))),
      matched_existing: Boolean(parsed.matched_existing),
      series_slug: toSeriesSlug(parsed.series_slug),
      series_name: String(parsed.series_name ?? "").trim(),
      ai_summary: String(parsed.ai_summary ?? "").trim(),
      model,
    };
  }

  throw new Error("All Gemini curation models failed");
}

async function main() {
  const fileEnv = loadLocalEnv();
  const supabaseUrl =
    process.env.NEXT_PUBLIC_SUPABASE_URL || fileEnv.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    fileEnv.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    fileEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    fileEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const geminiKey =
    process.env.GEMINI_API_KEY ||
    fileEnv.GEMINI_API_KEY ||
    process.env.GOOGLE_API_KEY ||
    fileEnv.GOOGLE_API_KEY;

  if (!supabaseUrl || !supabaseKey || !geminiKey) {
    throw new Error(
      "Missing NEXT_PUBLIC_SUPABASE_URL, SUPABASE key, or GEMINI_API_KEY"
    );
  }

  const listRes = await fetch(
    `${supabaseUrl}/rest/v1/photos?select=id,title,location,image_url,created_at&order=created_at.asc`,
    {
      headers: {
        apikey: supabaseKey,
        Authorization: `Bearer ${supabaseKey}`,
      },
    }
  );
  if (!listRes.ok) {
    throw new Error(`Failed to fetch photos: ${listRes.status}`);
  }
  const photos = await listRes.json();

  // Sequential pass maintaining growing series memory (identical to live /api/curate flow)
  const seriesMap = new Map();
  const results = [];

  for (const photo of photos) {
    const imgRes = await fetch(photo.image_url);
    const buf = Buffer.from(await imgRes.arrayBuffer());
    const existingList = Array.from(seriesMap.values());

    const curated = await curateWithGemini(
      geminiKey,
      buf.toString("base64"),
      existingList,
      photo.title
    );

    const existing = curated.series_slug
      ? seriesMap.get(curated.series_slug)
      : undefined;
    const finalSlug = existing?.slug ?? curated.series_slug;
    const finalName =
      existing?.name ??
      (curated.series_name || (finalSlug ? formatSlugAsTitle(finalSlug) : null));

    if (finalSlug && finalName) {
      if (existing) {
        existing.count += 1;
        if (curated.ai_summary && existing.clues.length < 4) {
          existing.clues.push(curated.ai_summary);
        }
      } else {
        seriesMap.set(finalSlug, {
          slug: finalSlug,
          name: finalName,
          count: 1,
          clues: curated.ai_summary ? [curated.ai_summary] : [],
        });
      }
    }

    results.push({
      id: photo.id,
      title: photo.title,
      score: curated.score,
      matched_existing: Boolean(existing || curated.matched_existing),
      series_slug: finalSlug,
      series_name: finalName,
      ai_summary: curated.ai_summary,
    });

    const serviceRoleKey =
      process.env.SUPABASE_SERVICE_ROLE_KEY || fileEnv.SUPABASE_SERVICE_ROLE_KEY;
    if (process.argv.includes("--apply") && serviceRoleKey) {
      await fetch(`${supabaseUrl}/rest/v1/photos?id=eq.${photo.id}`, {
        method: "PATCH",
        headers: {
          apikey: serviceRoleKey,
          Authorization: `Bearer ${serviceRoleKey}`,
          "Content-Type": "application/json",
          Prefer: "return=minimal",
        },
        body: JSON.stringify({
          ai_score: curated.score,
          series_slug: finalSlug,
          series_name: finalName,
          series_tag: finalSlug,
          ai_summary: curated.ai_summary,
        }),
      });
    }
  }

  console.log(JSON.stringify(results, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
