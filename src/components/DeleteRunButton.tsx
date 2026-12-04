"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";

interface DeleteRunButtonProps {
  runId: string;
  queryLabel: string;
  redirectTo?: string;
  compact?: boolean;
}

export function DeleteRunButton({
  runId,
  queryLabel,
  redirectTo,
  compact = false,
}: DeleteRunButtonProps) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!confirming) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !deleting) {
        setConfirming(false);
        setError(null);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [confirming, deleting]);

  const handleDelete = async () => {
    setDeleting(true);
    setError(null);
    try {
      const res = await fetch(`/api/runs/${encodeURIComponent(runId)}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Failed to delete report");
      }
      setConfirming(false);
      if (redirectTo) {
        router.push(redirectTo);
      }
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed");
      setDeleting(false);
    }
  };

  if (confirming) {
    return (
      <>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setConfirming(true)}
          className={
            compact
              ? "h-8 min-w-8 gap-1 border-zinc-200 bg-white px-2 text-xs text-zinc-600 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
              : "h-8 gap-1.5 border-zinc-200 bg-white text-xs text-zinc-600 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
          }
          title={`Delete report "${queryLabel}"`}
          aria-label={`Delete report ${queryLabel}`}
        >
          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          {!compact ? <span>Delete</span> : null}
        </Button>

        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/40 p-4"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby={`delete-title-${runId}`}
          aria-describedby={`delete-desc-${runId}`}
          onClick={(e) => {
            if (e.target === e.currentTarget && !deleting) {
              setConfirming(false);
              setError(null);
            }
          }}
        >
          <div className="w-full max-w-sm rounded-lg border border-zinc-200 bg-white p-5 shadow-lg">
            <h2
              id={`delete-title-${runId}`}
              className="text-sm font-semibold text-zinc-950"
            >
              Delete market run?
            </h2>
            <p
              id={`delete-desc-${runId}`}
              className="mt-1.5 text-xs leading-relaxed text-zinc-600"
            >
              This permanently removes{" "}
              <span className="font-medium text-zinc-900">&ldquo;{queryLabel}&rdquo;</span>{" "}
              and its local SQLite metrics. This action cannot be undone.
            </p>

            {error ? (
              <div
                role="alert"
                className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
              >
                {error}
              </div>
            ) : null}

            <div className="mt-4 flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                autoFocus
                disabled={deleting}
                onClick={() => {
                  setConfirming(false);
                  setError(null);
                }}
                className="h-9 border-zinc-200 bg-white px-3 text-xs text-zinc-700"
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={deleting}
                onClick={handleDelete}
                className="h-9 px-3 text-xs"
                aria-label={`Confirm delete ${queryLabel}`}
              >
                {deleting ? (
                  <span className="inline-flex items-center gap-1.5">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    Deleting...
                  </span>
                ) : (
                  "Delete Run"
                )}
              </Button>
            </div>
          </div>
        </div>
      </>
    );
  }

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={() => setConfirming(true)}
      className={
        compact
          ? "h-8 min-w-8 gap-1 border-zinc-200 bg-white px-2 text-xs text-zinc-600 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
          : "h-8 gap-1.5 border-zinc-200 bg-white text-xs text-zinc-600 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
      }
      title={`Delete report "${queryLabel}"`}
      aria-label={`Delete report ${queryLabel}`}
    >
      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
      {!compact ? <span>Delete</span> : null}
    </Button>
  );
}
