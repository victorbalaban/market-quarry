import { NextResponse } from "next/server";
import { listRunSummaries } from "@/db/repository";
import { ensureDemoSeeded } from "@/db/seed";

export const dynamic = "force-dynamic";

export async function GET() {
  ensureDemoSeeded();
  const runs = listRunSummaries();
  return NextResponse.json({ runs });
}
