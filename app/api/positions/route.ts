import { NextResponse } from "next/server";
import { z } from "zod";
import { CONFIG } from "@/lib/config";
import { loadPositionObjects } from "@/lib/data/app-data";
import { tryPropagate } from "@/lib/orbital/propagate";
import type { BatchPositionResult } from "@/lib/types";

export const dynamic = "force-dynamic";

const schema = z.object({
  ids: z.array(z.number().int().positive()).min(1).max(CONFIG.maxBatchIds),
  time: z.string().refine((value) => Number.isFinite(Date.parse(value))).optional(),
});

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be JSON" }, { status: 400 });
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid propagation request", details: parsed.error.issues.map((i) => i.message) },
      { status: 400 },
    );
  }

  let objects;
  try {
    objects = await loadPositionObjects([...new Set(parsed.data.ids)]);
  } catch {
    return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
  }
  const time = new Date(parsed.data.time ?? new Date().toISOString());
  const byId = new Map(objects.map((object) => [object.noradId, object]));
  const result: BatchPositionResult = { time: time.toISOString(), positions: [], errors: [], computed: 0 };

  for (const id of new Set(parsed.data.ids)) {
    const object = byId.get(id);
    if (!object) {
      result.errors.push({ noradId: id, reason: "Not in catalogue" });
      continue;
    }
    const outcome = tryPropagate(object, time);
    if (outcome.ok) result.positions.push(outcome.position);
    else result.errors.push({ noradId: id, reason: outcome.reason });
  }
  result.computed = result.positions.length;

  return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
}
