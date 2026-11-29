import { NextResponse } from "next/server";
import { loadObjectDetail } from "@/lib/data/app-data";
import { sampleTrajectory } from "@/lib/orbital/propagate";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  if (!/^\d{1,6}$/.test(id)) {
    return NextResponse.json({ error: "Invalid NORAD catalog number" }, { status: 400 });
  }

  const { data, error } = await loadObjectDetail(Number(id));
  if (error) return NextResponse.json({ error }, { status: 503 });
  const { object, generatedAt } = data;
  if (!object) {
    return NextResponse.json({ error: "Object not found in synchronized catalogue" }, { status: 404 });
  }

  const url = new URL(request.url);
  const trajectory = url.searchParams.get("trajectory") === "1";
  let path: Array<[number, number, number]> | null = null;
  if (trajectory && object.elements) {
    try {
      const now = Date.now();
      path = sampleTrajectory(object, new Date(now - 15 * 60_000), new Date(now + 75 * 60_000), 160);
    } catch {
      path = null;
    }
  }

  return NextResponse.json({ object, trajectory: path, syncedAt: generatedAt });
}
