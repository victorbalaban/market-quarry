"use client";

import { AlertTriangle, RefreshCw } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";

export default function HomeError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <AppShell>
      <div className="mx-auto max-w-lg rounded-lg border border-red-200 bg-white p-6">
        <div className="flex items-start gap-3">
          <AlertTriangle
            aria-hidden="true"
            className="mt-0.5 h-5 w-5 shrink-0 text-red-600"
          />
          <div className="space-y-3">
            <div>
              <h1 className="text-base font-semibold text-zinc-950">
                Could not load local research runs
              </h1>
              <p className="mt-1 text-sm text-zinc-600">
                {error.message ||
                  "MarketQuarry could not read from data/market.db."}
              </p>
            </div>
            <div className="rounded-md border border-zinc-200 bg-zinc-50 px-3 py-2 font-mono text-xs text-zinc-700">
              npm run db:seed
            </div>
            <p className="text-xs text-zinc-600">
              Ensure <code className="font-mono">data/market.db</code> is not
              locked by another process, or re-seed the demo database with the
              command above.
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={reset}
              className="gap-1.5 border-zinc-300 bg-white text-zinc-900"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Retry</span>
            </Button>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
