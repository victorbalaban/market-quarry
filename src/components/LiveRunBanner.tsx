"use client";

import { useEffect, useState } from "react";
import { Activity, AlertCircle, CheckCircle2 } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import type { RunStage, StageHistoryEntry } from "@/lib/schema";

interface RunStatusSnapshot {
  id: string;
  slug: string;
  query: string;
  productType: "physical" | "digital_saas";
  status: RunStage;
  progressPercent: number;
  stageMessage: string;
  stageHistory: StageHistoryEntry[];
  updatedAt: string;
  completedAt: string | null;
}

interface LiveRunBannerProps {
  runId: string;
  initialStatus: RunStatusSnapshot;
  onCompleted?: () => void;
}

const STAGE_LABEL: Record<RunStage, string> = {
  initialized: "Initialized",
  scraping_commerce: "Scraping Commerce",
  scraping_social: "Scraping Social & VoC",
  computing_stats: "Computing Stats",
  synthesizing_gtm: "Synthesizing GTM",
  validating: "Validating Schema",
  completed: "Completed",
  failed: "Failed",
};

export function LiveRunBanner({
  runId,
  initialStatus,
  onCompleted,
}: LiveRunBannerProps) {
  const [status, setStatus] = useState<RunStatusSnapshot>(initialStatus);

  const isTerminal = status.status === "completed" || status.status === "failed";

  useEffect(() => {
    if (isTerminal) return;

    const interval = setInterval(async () => {
      try {
        const res = await fetch(`/api/runs/${encodeURIComponent(runId)}/status`, {
          cache: "no-store",
        });
        if (!res.ok) return;
        const data = (await res.json()) as RunStatusSnapshot;
        setStatus(data);
        if (data.status === "completed" && onCompleted) {
          onCompleted();
        }
      } catch {
        // Keep polling silently on transient local reload errors
      }
    }, 2000);

    return () => clearInterval(interval);
  }, [runId, isTerminal, onCompleted]);

  if (status.status === "completed") {
    return (
      <Card className="rounded-md py-2 shadow-none">
        <CardContent className="flex flex-wrap items-center justify-between gap-2 px-3.5 text-xs text-muted-foreground">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-3.5 w-3.5 text-foreground/80" aria-hidden="true" />
            <span className="font-medium text-foreground">Run Complete</span>
            <span className="text-muted-foreground/60">·</span>
            <span>{status.stageMessage}</span>
          </div>
          <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
            {status.completedAt ? new Date(status.completedAt).toLocaleString() : ""}
          </span>
        </CardContent>
      </Card>
    );
  }

  if (status.status === "failed") {
    return (
      <Card className="rounded-md border-red-200 bg-red-50 py-2.5 text-red-800 shadow-none">
        <CardContent className="flex items-center justify-between gap-3 px-3.5 text-xs">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 text-red-600" aria-hidden="true" />
            <span className="font-medium">Pipeline Halted:</span>
            <span>{status.stageMessage}</span>
          </div>
          <span className="font-mono text-[11px] tabular-nums">{status.progressPercent}%</span>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="rounded-md border-blue-200 bg-blue-50/60 py-3.5 shadow-none">
      <CardContent className="px-3.5">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-xs">
            <Activity className="h-3.5 w-3.5 animate-pulse text-blue-600" aria-hidden="true" />
            <span className="font-semibold text-foreground">
              {STAGE_LABEL[status.status]}
            </span>
            <span className="text-muted-foreground/60">·</span>
            <span className="text-foreground/80">{status.stageMessage}</span>
          </div>
          <span className="font-mono text-xs font-medium text-blue-700 tabular-nums">
            {status.progressPercent}%
          </span>
        </div>
        <Progress
          value={Math.min(100, Math.max(0, status.progressPercent))}
          aria-label={`${STAGE_LABEL[status.status]} progress`}
          className="mt-2 w-full [&_[data-slot=progress-track]]:bg-border [&_[data-slot=progress-indicator]]:bg-blue-600"
        />
      </CardContent>
    </Card>
  );
}
