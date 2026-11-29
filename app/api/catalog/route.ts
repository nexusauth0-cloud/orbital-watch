import { NextResponse } from "next/server";
import { catalogQuerySchema } from "@/lib/data/queries";
import { getCatalogueRepository } from "@/lib/data/repositories";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const parsed = catalogQuerySchema.safeParse(Object.fromEntries(url.searchParams.entries()));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid catalogue query", details: parsed.error.issues.map((issue) => issue.message) },
      { status: 400 },
    );
  }

  try {
    const repository = getCatalogueRepository();
    const [result, state] = await Promise.all([
      repository.queryCatalog(parsed.data),
      repository.getCurrentState(),
    ]);
    return NextResponse.json({ ...result, syncedAt: state?.generatedAt ?? null });
  } catch {
    return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
  }
}
