import { AppShell } from "@/components/AppShell";
import { RunDashboardSkeleton } from "@/components/dashboard/RunDashboardSkeleton";

export default function RunDetailLoading() {
  return (
    <AppShell breadcrumb="Loading run…">
      <RunDashboardSkeleton />
    </AppShell>
  );
}
