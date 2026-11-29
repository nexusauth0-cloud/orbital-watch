import { NextResponse } from "next/server";
import { z } from "zod";
import { loadPropagationObjects } from "@/lib/data/app-data";
import { screenConjunctions } from "@/lib/data/conjunctions";
import { getCatalogueRepository } from "@/lib/data/repositories";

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
  const time = parsed.data.time ? new Date(parsed.data.time) : new Date();
  if (Number.isNaN(time.getTime())) {
    return NextResponse.json({ error: "Invalid screening time" }, { status: 400 });
  }

  try {
    const [objects, state] = await Promise.all([
      loadPropagationObjects(),
      getCatalogueRepository().getCurrentState(),
    ]);
    if (objects.length === 0) {
      return NextResponse.json({ error: "No synchronized catalogue available" }, { status: 503 });
    }
    const result = screenConjunctions(
      {
        version: 1,
        generatedAt: state?.generatedAt ?? new Date(0).toISOString(),
        objects,
        providers: [],
        publishedCatalogueCount: state?.publishedCatalogueCount ?? null,
        changes: [],
      },
      time,
      parsed.data.threshold,
      parsed.data.limit,
    );
    return NextResponse.json({ ...result, time: time.toISOString(), syncedAt: state?.generatedAt ?? null });
  } catch {
    return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
  }
}
