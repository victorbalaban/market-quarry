import { AppShell } from "@/components/AppShell";
import { RunsIndexClient } from "@/components/RunsIndexClient";
import { listRunSummaries } from "@/db/repository";
import { ensureDemoSeeded } from "@/db/seed";

export const dynamic = "force-dynamic";

export default function HomePage() {
  ensureDemoSeeded();
  const runs = listRunSummaries();

  return (
    <AppShell>
      <RunsIndexClient runs={runs} />
    </AppShell>
  );
}
