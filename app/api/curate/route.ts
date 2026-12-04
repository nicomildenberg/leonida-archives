import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";
import { sanitizeEnvValue } from "@/utils/supabase/env";
import {
  formatSlugAsTitle,
  resolveSeriesIdentity,
  toSeriesSlug,
} from "@/utils/series";

const CURATION_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.5-flash",
  "gemini-3.8-flash",
] as const;

interface ExistingSeriesEntry {
  slug: string;
  name: string;
  count: number;
  clues: string[];
}

function buildCurationPrompt(
  existingSeries: ExistingSeriesEntry[],
  photoHintTitle?: string
): string {
  const catalogBlock =
    existingSeries.length === 0
      ? "EXISTING SERIES IN ARCHIVE: (none yet — create the first canonical series_slug and series_name for this subject)."
      : [
          "EXISTING SERIES IN ARCHIVE (check EVERY entry carefully before creating a new series):",
          ...existingSeries.map((s) => {
            const clueText =
              s.clues.length > 0
                ? ` | visual clues: ${s.clues.slice(0, 3).join(" ; ")}`
                : "";
            return `- slug: "${s.slug}" | name: "${s.name}" (${s.count} frame${
              s.count === 1 ? "" : "s"
            })${clueText}`;
          }),
        ].join("\n");

  const titleHint = photoHintTitle?.trim()
    ? `\nUploader optional title/note for this frame: "${photoHintTitle.trim()}"`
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
${catalogBlock}${titleHint}

Decide whether this photograph belongs to one of the EXISTING SERIES above or starts a NEW series:
- STRICT ANTI-FALSE-MERGE RULE: NEVER merge different vehicle types just because they share a color! For example, a purple motorcycle and a purple/pink sports car are DIFFERENT vehicles and MUST NOT share a series. Similarly, NEVER merge solo shots of different protagonists (e.g. Jason vs. Lucia) unless they share the exact same vehicle or exact same room/location shoot.
- PRIORITY 1 (Exact Same Vehicle Build): Compare exact vehicle category + body lines + livery/paint pattern + wheel design (e.g., an 80s Testarossa / Cheetah Classic wedge supercar with purple-and-pink stripes and white 5-spoke star rims). If a photo shows THAT EXACT SAME car — whether full-body, with a character leaning out its window, or a tight close-up of its fender/5-spoke rim behind foliage — you MUST assign that existing car series's exact "series_slug" and "series_name"!
- PRIORITY 2 (Exact Same Protagonist Shoot): Only when the frame is NOT part of an existing car build series, check if it features the exact same character & outfit (e.g., two solo frames of Jason wearing a black beanie and white t-shirt). If so, reuse that character series's exact "series_slug" and "series_name".
- NEW SERIES: Whenever the frame depicts a distinct vehicle, a distinct solo protagonist, or a standalone scene not matching Priorities 1-2 above, create a concise kebab-case "series_slug" (2-4 words, e.g. "cheetah-classic-magenta", "jason-leonida", "sliders-drift-sedan") and a clean editorial "series_name" (2-4 words, Title Case). Named after the primary vehicle build if a hero car is featured, or the character/scene otherwise.

TASK 3 — VISUAL FINGERPRINT ("ai_summary"):
Write 1 concise sentence in English listing concrete visual identifiers (exact car style, paint colors, wheel design, decals, character & outfit, lighting/environment) so future close-up angles of this subject can be matched reliably.

Return ONLY valid JSON matching the schema.`;
}

function clampScore(value: unknown): number {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) return 50;
  return Math.max(0, Math.min(100, Math.round(num)));
}

interface GeminiPart {
  text?: string;
  thought?: boolean;
}

export async function POST(request: Request) {
  try {
    const cookieStore = await cookies();
    const supabase = createClient(cookieStore);
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const apiKey =
      sanitizeEnvValue(process.env.GEMINI_API_KEY) ||
      sanitizeEnvValue(process.env.GOOGLE_API_KEY);

    const formData = await request.formData();
    const file = formData.get("file");
    const excludePhotoId = String(formData.get("excludePhotoId") ?? "").trim();
    const hintTitle = String(formData.get("title") ?? "").trim();

    if (!(file instanceof Blob)) {
      return NextResponse.json(
        { error: "Missing image file" },
        { status: 400 }
      );
    }

    if (!apiKey) {
      return NextResponse.json({
        score: 50,
        series_slug: null,
        series_name: null,
        ai_summary: null,
        matched_existing: false,
        fallback: true,
        reason: "GEMINI_API_KEY is empty — defaulted to 50.",
      });
    }

    // 1. Query existing series from Supabase so Gemini has full shoot continuity context
    const { data: existingRows } = await supabase
      .from("photos")
      .select(
        "id, series_slug, series_name, series_tag, ai_summary, title, location"
      )
      .order("created_at", { ascending: false })
      .limit(200);

    const seriesMap = new Map<string, ExistingSeriesEntry>();
    for (const row of existingRows ?? []) {
      if (excludePhotoId && row.id === excludePhotoId) continue;

      const { slug, name } = resolveSeriesIdentity(row);
      if (!slug || !name) continue;

      const clueParts = [row.ai_summary, row.title, row.location]
        .map((s) => s?.trim())
        .filter((s): s is string => Boolean(s));

      const existing = seriesMap.get(slug);
      if (existing) {
        existing.count += 1;
        for (const clue of clueParts) {
          if (!existing.clues.includes(clue) && existing.clues.length < 4) {
            existing.clues.push(clue);
          }
        }
      } else {
        seriesMap.set(slug, {
          slug,
          name,
          count: 1,
          clues: clueParts.slice(0, 3),
        });
      }
    }

    const existingSeriesList = Array.from(seriesMap.values());
    const promptText = buildCurationPrompt(existingSeriesList, hintTitle);

    const arrayBuffer = await file.arrayBuffer();
    const base64Image = Buffer.from(arrayBuffer).toString("base64");
    const mimeType = file.type || "image/webp";

    const requestBody = JSON.stringify({
      contents: [
        {
          parts: [
            { text: promptText },
            {
              inlineData: {
                mimeType,
                data: base64Image,
              },
            },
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
    });

    let lastErrorReason = "No model responded";

    for (const model of CURATION_MODELS) {
      const geminiResponse = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
          apiKey
        )}`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: requestBody,
        }
      );

      if (!geminiResponse.ok) {
        const errText = await geminiResponse.text();
        lastErrorReason = `${model} (${geminiResponse.status}): ${errText.slice(
          0,
          120
        )}`;
        continue;
      }

      const payload = await geminiResponse.json();
      const parts: GeminiPart[] =
        payload?.candidates?.[0]?.content?.parts ?? [];
      const answerPart =
        parts.find((p) => !p.thought && typeof p.text === "string") ?? parts[0];
      const rawText = answerPart?.text ?? "";

      let parsedScore = 50;
      let rawSlug: string | null = null;
      let rawName: string | null = null;
      let rawSummary: string | null = null;
      let matchedExisting = false;

      try {
        const parsed = JSON.parse(rawText);
        parsedScore = clampScore(parsed?.score);
        rawSlug = toSeriesSlug(parsed?.series_slug);
        rawName =
          typeof parsed?.series_name === "string"
            ? parsed.series_name.trim()
            : null;
        rawSummary =
          typeof parsed?.ai_summary === "string"
            ? parsed.ai_summary.trim()
            : null;
        matchedExisting = Boolean(parsed?.matched_existing);
      } catch {
        const match = rawText.match(/\d+/);
        if (match) {
          parsedScore = clampScore(Number(match[0]));
        }
      }

      // Canonicalize against existing series in DB if slug matches
      const canonicalExisting = rawSlug ? seriesMap.get(rawSlug) : undefined;
      const finalSlug = canonicalExisting?.slug ?? rawSlug;
      const finalName =
        canonicalExisting?.name ??
        (rawName && rawName.length > 0
          ? rawName
          : finalSlug
          ? formatSlugAsTitle(finalSlug)
          : null);

      return NextResponse.json({
        score: parsedScore,
        series_slug: finalSlug,
        series_name: finalName,
        ai_summary: rawSummary,
        matched_existing: Boolean(canonicalExisting || matchedExisting),
        model,
        fallback: false,
      });
    }

    return NextResponse.json({
      score: 50,
      series_slug: null,
      series_name: null,
      ai_summary: null,
      matched_existing: false,
      fallback: true,
      reason: lastErrorReason,
    });
  } catch (err) {
    return NextResponse.json({
      score: 50,
      series_slug: null,
      series_name: null,
      ai_summary: null,
      matched_existing: false,
      fallback: true,
      reason: err instanceof Error ? err.message : "Unexpected curation error",
    });
  }
}
