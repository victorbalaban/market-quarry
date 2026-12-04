"use client";

import { useEffect, useState } from "react";
import { Activity, AlertCircle, CheckCircle2 } from "lucide-react";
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
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-zinc-200 bg-white px-3.5 py-2 text-xs text-zinc-600">
        <div className="flex items-center gap-2">
          <CheckCircle2 className="h-3.5 w-3.5 text-zinc-700" />
          <span className="font-medium text-zinc-900">Run Complete</span>
          <span className="text-zinc-400">·</span>
          <span>{status.stageMessage}</span>
        </div>
        <span className="font-mono text-[11px] text-zinc-500 tabular-nums">
          {status.completedAt ? new Date(status.completedAt).toLocaleString() : ""}
        </span>
      </div>
    );
  }

  if (status.status === "failed") {
    return (
      <div className="flex items-center justify-between gap-3 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
        <div className="flex items-center gap-2">
          <AlertCircle className="h-4 w-4 text-red-600" />
          <span className="font-medium">Pipeline Halted:</span>
          <span>{status.stageMessage}</span>
        </div>
        <span className="font-mono text-[11px] tabular-nums">{status.progressPercent}%</span>
      </div>
    );
  }

  return (
    <div className="rounded-md border border-blue-200 bg-blue-50/60 p-3.5">
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-2 text-xs">
          <Activity className="h-3.5 w-3.5 animate-pulse text-blue-600" />
          <span className="font-semibold text-zinc-950">
            {STAGE_LABEL[status.status]}
          </span>
          <span className="text-zinc-400">·</span>
          <span className="text-zinc-700">{status.stageMessage}</span>
        </div>
        <span className="font-mono text-xs font-medium text-blue-700 tabular-nums">
          {status.progressPercent}%
        </span>
      </div>
      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-zinc-200">
        <div
          className="h-full bg-blue-600 transition-all duration-300"
          style={{ width: `${Math.min(100, Math.max(0, status.progressPercent))}%` }}
        />
      </div>
    </div>
  );
}
