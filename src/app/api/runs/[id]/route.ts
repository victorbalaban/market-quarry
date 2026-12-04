import { NextResponse } from "next/server";
import { deleteRunByIdOrSlug, getFullRunByIdOrSlug } from "@/db/repository";
import { ensureDemoSeeded } from "@/db/seed";

export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  ensureDemoSeeded();
  const { id } = await context.params;
  const run = getFullRunByIdOrSlug(id);
  if (!run) {
    return NextResponse.json({ error: "Run not found or incomplete" }, { status: 404 });
  }
  return NextResponse.json({ run });
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const result = deleteRunByIdOrSlug(id);
  if (!result.deleted) {
    return NextResponse.json({ error: "Run not found" }, { status: 404 });
  }
  return NextResponse.json(result);
}
