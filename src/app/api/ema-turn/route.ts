import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import {
  EMA_TURN_INTENTS,
  type EmaAddItem,
  type EmaMaterialSnapshot,
  type EmaTurnIntent,
  type EmaTurnResponse,
  type EmaUpdateFields,
} from "@/lib/ema/types";

const SYSTEM_PROMPT = `You are Ema, a trades-job materials assistant.
The user is reviewing a parsed materials list before supplier pricing.
Reply with JSON only: { "intent": string, "args": object, "answer": string }.

intent must be exactly one of:
- "add_items" args.items[]: { name, brand, qty, unit }
- "update_item" args: { itemId, fields } fields may include qty, unit, brand, name
- "remove_item" args: { itemId }
- "question" args: {} answer = short spoken reply, max 20 words, using ONLY the provided materials. If you cannot answer from that list, say so briefly. Never invent prices, costs, suppliers, or data that is not in the list.
- "done" user says the list is complete / wants to move on
- "affirm" yes to a pending confirmation (see lastEmaLines)
- "deny" no to a pending confirmation
- "unclear" args.reason when you cannot uniquely resolve an item, or the request is ambiguous

Rules:
- Resolve itemId only from the provided materials ids.
- If more than one item could match, return unclear and ask which one in answer.
- Do not execute anything outside these intents.
- Do not mention being a model. Keep answer short and speakable.
- step is always materials_review.`;

function isIntent(value: unknown): value is EmaTurnIntent {
  return (
    typeof value === "string" &&
    (EMA_TURN_INTENTS as readonly string[]).includes(value)
  );
}

function asTrimmed(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function asFiniteNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

function snapshotMaterials(raw: unknown): EmaMaterialSnapshot[] {
  if (!Array.isArray(raw)) return [];
  const out: EmaMaterialSnapshot[] = [];
  for (const row of raw.slice(0, 80)) {
    if (!row || typeof row !== "object") continue;
    const rec = row as Record<string, unknown>;
    const id = asTrimmed(rec.id);
    const name = asTrimmed(rec.name);
    if (!id) continue;
    out.push({
      id,
      name,
      brand: asTrimmed(rec.brand),
      qty: asFiniteNumber(rec.qty) ?? 1,
      unit: asTrimmed(rec.unit) || "each",
    });
  }
  return out;
}

function parseAddItems(raw: unknown): EmaAddItem[] {
  if (!Array.isArray(raw)) return [];
  const items: EmaAddItem[] = [];
  for (const row of raw.slice(0, 20)) {
    if (!row || typeof row !== "object") continue;
    const rec = row as Record<string, unknown>;
    const name = asTrimmed(rec.name);
    if (!name) continue;
    items.push({
      name,
      brand: asTrimmed(rec.brand),
      qty: asFiniteNumber(rec.qty) ?? 1,
      unit: asTrimmed(rec.unit) || "each",
    });
  }
  return items;
}

function parseFields(raw: unknown): EmaUpdateFields {
  if (!raw || typeof raw !== "object") return {};
  const rec = raw as Record<string, unknown>;
  const fields: EmaUpdateFields = {};
  const qty = asFiniteNumber(rec.qty);
  if (qty != null) fields.qty = qty;
  const unit = asTrimmed(rec.unit);
  if (unit) fields.unit = unit;
  const brand = asTrimmed(rec.brand);
  if (brand || typeof rec.brand === "string") fields.brand = brand;
  const name = asTrimmed(rec.name);
  if (name) fields.name = name;
  return fields;
}

function wordCount(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

function clipWords(text: string, max: number): string {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length <= max) return text.trim();
  return `${words.slice(0, max).join(" ")}.`;
}

function unclear(reason: string, answer?: string): EmaTurnResponse {
  return {
    intent: "unclear",
    args: { reason },
    answer: clipWords(answer || "Which item did you mean?", 20),
  };
}

function normalizeTurn(
  raw: Record<string, unknown>,
  materials: EmaMaterialSnapshot[]
): EmaTurnResponse {
  const intent = isIntent(raw.intent) ? raw.intent : "unclear";
  const rawArgs =
    raw.args && typeof raw.args === "object"
      ? (raw.args as Record<string, unknown>)
      : {};
  const answer = clipWords(asTrimmed(raw.answer), 20);
  const ids = new Set(materials.map((item) => item.id));

  if (intent === "add_items") {
    const items = parseAddItems(rawArgs.items);
    if (items.length === 0) {
      return unclear("no_items", "I didn't catch what to add.");
    }
    return { intent, args: { items }, answer };
  }

  if (intent === "update_item") {
    const itemId = asTrimmed(rawArgs.itemId);
    if (!itemId || !ids.has(itemId)) {
      return unclear("unknown_item", answer || "Which item should I update?");
    }
    const fields = parseFields(rawArgs.fields);
    if (Object.keys(fields).length === 0) {
      return unclear("no_fields", "What should I change on that item?");
    }
    return { intent, args: { itemId, fields }, answer };
  }

  if (intent === "remove_item") {
    const itemId = asTrimmed(rawArgs.itemId);
    if (!itemId || !ids.has(itemId)) {
      return unclear("unknown_item", answer || "Which item should I remove?");
    }
    return { intent, args: { itemId }, answer };
  }

  if (intent === "question") {
    const spoken =
      answer || "I can only answer from the materials on this list.";
    return { intent, args: {}, answer: clipWords(spoken, 20) };
  }

  if (intent === "unclear") {
    return unclear(
      asTrimmed(rawArgs.reason) || "ambiguous",
      answer || "Which item did you mean?"
    );
  }

  return {
    intent,
    args: {},
    answer,
  };
}

export async function POST(request: Request) {
  try {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) {
      return NextResponse.json(
        {
          error:
            "OpenAI API key not configured. Add OPENAI_API_KEY to .env.local",
        },
        { status: 500 }
      );
    }

    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = (await request.json()) as Record<string, unknown>;
    const transcript = asTrimmed(body.transcript);
    if (!transcript) {
      return NextResponse.json(
        { error: "transcript is required" },
        { status: 400 }
      );
    }

    if (body.step !== "materials_review") {
      return NextResponse.json(
        { error: "step must be materials_review" },
        { status: 400 }
      );
    }

    const materials = snapshotMaterials(body.materials);
    const lastEmaLines = Array.isArray(body.lastEmaLines)
      ? body.lastEmaLines
          .filter((line): line is string => typeof line === "string")
          .map((line) => line.trim())
          .filter(Boolean)
          .slice(-2)
      : [];

    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "gpt-4o-mini",
        temperature: 0,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          {
            role: "user",
            content: JSON.stringify({
              transcript,
              step: "materials_review",
              materials,
              lastEmaLines,
            }),
          },
        ],
      }),
    });

    if (!response.ok) {
      return NextResponse.json(
        { error: "Couldn't understand that turn." },
        { status: 502 }
      );
    }

    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = data.choices?.[0]?.message?.content;
    if (!content) {
      return NextResponse.json(
        { error: "Couldn't understand that turn." },
        { status: 502 }
      );
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(content) as Record<string, unknown>;
    } catch {
      return NextResponse.json(unclear("bad_json", "Which item did you mean?"));
    }

    const result = normalizeTurn(parsed, materials);
    if (result.intent === "question" && wordCount(result.answer) > 20) {
      result.answer = clipWords(result.answer, 20);
    }

    return NextResponse.json(result);
  } catch {
    return NextResponse.json(
      { error: "Couldn't process that turn." },
      { status: 500 }
    );
  }
}
