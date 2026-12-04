import { notFound } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { RunDashboardClient } from "@/components/dashboard/RunDashboardClient";
import { getRunViewStateByIdOrSlug } from "@/db/repository";
import { ensureDemoSeeded } from "@/db/seed";

export const dynamic = "force-dynamic";

export default async function RunDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  ensureDemoSeeded();
  const { slug } = await params;
  const viewState = getRunViewStateByIdOrSlug(slug);

  if (!viewState) {
    notFound();
  }

  return (
    <AppShell breadcrumb={viewState.status.query}>
      <RunDashboardClient
        status={viewState.status}
        payload={viewState.payload}
      />
    </AppShell>
  );
}
