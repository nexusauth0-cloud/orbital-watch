import { NextResponse } from "next/server";
import { z } from "zod";
import { screenConjunctions } from "@/lib/data/conjunctions";
import { readSnapshot } from "@/lib/data/store";

export const dynamic = "force-dynamic";

const schema = z.object({
  time: z.iso.datetime({ offset: true }).optional(),
  threshold: z.coerce.number().finite().min(1).max(500).default(50),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export async function GET(request: Request) {
  const url = new URL(request.url);
  const parsed = schema.safeParse(Object.fromEntries(url.searchParams.entries()));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid screening parameters", details: parsed.error.issues.map((issue) => issue.message) },
      { status: 400 },
    );
  }
  const snapshot = await readSnapshot();
  if (!snapshot) {
    return NextResponse.json({ error: "No synchronized catalogue available" }, { status: 503 });
  }
  const time = parsed.data.time ? new Date(parsed.data.time) : new Date();
  if (Number.isNaN(time.getTime())) {
    return NextResponse.json({ error: "Invalid screening time" }, { status: 400 });
  }
  const result = screenConjunctions(snapshot, time, parsed.data.threshold, parsed.data.limit);
  return NextResponse.json({ ...result, time: time.toISOString(), syncedAt: snapshot.generatedAt });
}
