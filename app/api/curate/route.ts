import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";

const CURATION_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.5-flash",
  "gemini-3.8-flash",
] as const;

const CURATION_PROMPT = `You are an elite editorial photography art director curating an in-game visual archive of Grand Theft Auto VI (State of Leonida / Vice City).
Evaluate this photograph from 0 to 100 based on:
1. Framing, rule of thirds, silhouette clarity, and visual balance
2. Lighting quality (golden hour, neon reflections, volumetric fog, night contrast)
3. Color harmony and tonal depth
4. Cinematic storytelling and sense of place

Be discerning and realistic across the 0-100 scale (average casual screenshots: 45-62, strong editorial shots: 68-84, extraordinary museum-grade frames: 85-98).
Return ONLY a JSON object matching {"score": number}.`;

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

    const rawGeminiKey =
      process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || "";
    const apiKey = rawGeminiKey
      .trim()
      .replace(/^['"]+|['"]+$/g, "")
      .trim();

    if (!apiKey) {
      return NextResponse.json({
        score: 50,
        fallback: true,
        reason: "GEMINI_API_KEY is empty in .env.local — defaulted to 50.",
      });
    }

    const formData = await request.formData();
    const file = formData.get("file");

    if (!(file instanceof Blob)) {
      return NextResponse.json(
        { error: "Missing image file" },
        { status: 400 }
      );
    }

    const arrayBuffer = await file.arrayBuffer();
    const base64Image = Buffer.from(arrayBuffer).toString("base64");
    const mimeType = file.type || "image/webp";

    const requestBody = JSON.stringify({
      contents: [
        {
          parts: [
            { text: CURATION_PROMPT },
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
        temperature: 0.2,
        responseMimeType: "application/json",
        responseSchema: {
          type: "OBJECT",
          properties: {
            score: {
              type: "INTEGER",
            },
          },
          required: ["score"],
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
      try {
        const parsed = JSON.parse(rawText);
        parsedScore = clampScore(parsed?.score);
      } catch {
        const match = rawText.match(/\d+/);
        if (match) {
          parsedScore = clampScore(Number(match[0]));
        }
      }

      return NextResponse.json({
        score: parsedScore,
        model,
        fallback: false,
      });
    }

    return NextResponse.json({
      score: 50,
      fallback: true,
      reason: lastErrorReason,
    });
  } catch (err) {
    return NextResponse.json({
      score: 50,
      fallback: true,
      reason: err instanceof Error ? err.message : "Unexpected curation error",
    });
  }
}
