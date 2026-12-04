import { FlaskConical, ShieldCheck } from "lucide-react";
import type { Confidence, DataType } from "@/lib/schema";

interface DataIntegrityBadgeProps {
  dataType: DataType;
  confidence?: Confidence;
  onClick?: () => void;
}

export function DataIntegrityBadge({
  dataType,
  confidence,
  onClick,
}: DataIntegrityBadgeProps) {
  const isVerified = dataType === "verified";
  const label = isVerified ? "Verified" : "Estimated";
  const confText = confidence ? ` · ${confidence}` : "";

  const baseClass = isVerified
    ? "border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100/80"
    : "border-dashed border-amber-300 bg-amber-50/70 text-amber-800 hover:bg-amber-100/70";

  const icon = isVerified ? (
    <ShieldCheck className="h-3 w-3 shrink-0 text-emerald-700" />
  ) : (
    <FlaskConical className="h-3 w-3 shrink-0 text-amber-700" />
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`inline-flex min-h-[26px] items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${baseClass}`}
        title="Inspect provenance, sources, and formula"
      >
        {icon}
        <span>
          {label}
          {confText}
        </span>
      </button>
    );
  }

  return (
    <span
      className={`inline-flex min-h-[24px] items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider ${baseClass}`}
    >
      {icon}
      <span>
        {label}
        {confText}
      </span>
    </span>
  );
}
