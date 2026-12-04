import { NextResponse } from "next/server";
import { getRunStatusByIdOrSlug } from "@/db/repository";
import { ensureDemoSeeded } from "@/db/seed";

export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  ensureDemoSeeded();
  const { id } = await context.params;
  const status = getRunStatusByIdOrSlug(id);
  if (!status) {
    return NextResponse.json({ error: "Run not found" }, { status: 404 });
  }
  return NextResponse.json(status);
}
