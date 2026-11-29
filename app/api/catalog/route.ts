import { NextResponse } from "next/server";
import { catalogQuerySchema, queryCatalog } from "@/lib/data/queries";
import { readSnapshot } from "@/lib/data/store";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const parsed = catalogQuerySchema.safeParse(Object.fromEntries(url.searchParams.entries()));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid catalogue query", details: parsed.error.issues.map((i) => i.message) },
      { status: 400 },
    );
  }
  const snapshot = await readSnapshot();
  if (!snapshot) {
    return NextResponse.json({
      items: [],
      total: 0,
      page: parsed.data.page,
      limit: parsed.data.limit,
      syncedAt: null,
    });
  }
  const result = queryCatalog(snapshot, parsed.data);
  return NextResponse.json({ ...result, syncedAt: snapshot.generatedAt });
}
