import { AppShell } from "@/components/AppShell";
import { DashboardHomeClient } from "@/components/DashboardHomeClient";
import { listRunSummaries } from "@/db/repository";
import { ensureDemoSeeded } from "@/db/seed";

export const dynamic = "force-dynamic";

export default function HomePage() {
  ensureDemoSeeded();
  const runs = listRunSummaries();

  return (
    <AppShell>
      <DashboardHomeClient runs={runs} />
    </AppShell>
  );
}
