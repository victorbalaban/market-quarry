"use client";

import { AlertTriangle, RefreshCw } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

export default function HomeError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <AppShell>
      <Card className="mx-auto max-w-lg border-red-200 py-6 shadow-none">
        <CardContent className="flex items-start gap-3 px-6">
          <AlertTriangle
            aria-hidden="true"
            className="mt-0.5 h-5 w-5 shrink-0 text-red-600"
          />
          <div className="space-y-3">
            <div>
              <h1 className="text-base font-semibold text-foreground">
                Could not load local research runs
              </h1>
              <p className="mt-1 text-sm text-muted-foreground">
                {error.message ||
                  "MarketQuarry could not read from data/market.db."}
              </p>
            </div>
            <div className="rounded-md border border-border bg-muted/60 px-3 py-2 font-mono text-xs text-foreground/80">
              npm run db:seed
            </div>
            <p className="text-xs text-muted-foreground">
              Ensure <code className="font-mono">data/market.db</code> is not
              locked by another process, or re-seed the demo database with the
              command above.
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={reset}
              className="gap-1.5 text-xs"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Retry</span>
            </Button>
          </div>
        </CardContent>
      </Card>
    </AppShell>
  );
}
