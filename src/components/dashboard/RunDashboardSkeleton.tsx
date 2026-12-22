import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import type { RegionCode } from "@/lib/schema";

interface RunDashboardSkeletonProps {
  id?: string;
  query?: string;
  productType?: "physical" | "digital_saas";
  regions?: RegionCode[];
}

export function RunDashboardSkeleton({
  id,
  query,
  productType,
  regions,
}: RunDashboardSkeletonProps) {
  return (
    <div
      className="space-y-4"
      aria-busy="true"
      aria-live="polite"
      aria-label={query ? `Loading ${query}` : "Loading run dashboard"}
    >
      {/* Header matching RunDashboardClient */}
      <div className="mq-route-enter flex flex-col justify-between gap-3 pb-1 lg:flex-row lg:items-end">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            {productType ? (
              <Badge
                variant="outline"
                className="bg-card font-normal text-foreground/80"
              >
                {productType === "physical" ? "Physical Product" : "Digital / SaaS"}
              </Badge>
            ) : (
              <Skeleton className="h-5 w-28 rounded-md" />
            )}

            {regions && regions.length > 0 ? (
              regions.map((r) => (
                <Badge
                  key={r}
                  variant="outline"
                  className="bg-muted/50 font-mono text-[10px] font-medium text-foreground/80"
                >
                  {r}
                </Badge>
              ))
            ) : (
              <>
                <Skeleton className="h-5 w-9 rounded-md" />
                <Skeleton className="h-5 w-9 rounded-md" />
              </>
            )}

            <Skeleton className="h-4 w-32" />
            {id ? (
              <span className="hidden font-mono text-[11px] text-muted-foreground sm:inline">
                {id}
              </span>
            ) : (
              <Skeleton className="hidden h-4 w-24 sm:inline-block" />
            )}
          </div>

          {query ? (
            <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-foreground sm:text-[26px]">
              {query}
            </h1>
          ) : (
            <Skeleton className="mt-2 h-8 w-72 sm:w-96" />
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Skeleton className="h-9 w-28 rounded-md sm:h-8" />
          <Skeleton className="h-9 w-40 rounded-md sm:h-8" />
          <Skeleton className="h-9 w-24 rounded-md sm:h-8" />
        </div>
      </div>

      {/* Primary 5-View Navigation Bar placeholder */}
      <div className="sticky top-12 z-20 -mx-1 border-b border-border bg-background/95 px-1 backdrop-blur-sm">
        <div className="flex h-11 items-center gap-5 overflow-hidden px-3 sm:h-10">
          <Skeleton className="h-4 w-16" />
          <Skeleton className="h-4 w-36" />
          <Skeleton className="h-4 w-44" />
          <Skeleton className="h-4 w-32" />
          <Skeleton className="hidden h-4 w-36 sm:block" />
        </div>
      </div>

      {/* Contextual Display & Filter Toolbar placeholder */}
      <Card className="rounded-lg py-2 shadow-none">
        <CardContent className="flex flex-wrap items-center justify-between gap-2.5 px-3">
          <div className="flex flex-wrap items-center gap-3">
            <Skeleton className="h-6 w-36 rounded-md" />
            <Skeleton className="h-6 w-36 rounded-md" />
            <Skeleton className="h-6 w-40 rounded-md" />
            <Skeleton className="h-6 w-36 rounded-md" />
          </div>
          <Skeleton className="h-4 w-24" />
        </CardContent>
      </Card>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Card key={i} className="shadow-none">
            <CardHeader className="pb-1.5">
              <div className="flex items-center justify-between gap-2">
                <Skeleton className="h-3.5 w-28" />
                <Skeleton className="h-4 w-14 rounded-full" />
              </div>
            </CardHeader>
            <CardContent>
              <Skeleton className="h-7 w-24" />
              <Skeleton className="mt-2 h-3.5 w-36" />
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {Array.from({ length: 2 }).map((_, i) => (
          <Card key={i} className="shadow-none">
            <CardHeader>
              <Skeleton className="h-4 w-44" />
              <Skeleton className="mt-1.5 h-3.5 w-64" />
            </CardHeader>
            <CardContent>
              <Skeleton className="h-64 w-full rounded-md" />
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
