import { FlaskConical, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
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
    <ShieldCheck className="h-3 w-3 shrink-0 text-emerald-700" aria-hidden="true" />
  ) : (
    <FlaskConical className="h-3 w-3 shrink-0 text-amber-700" aria-hidden="true" />
  );

  if (onClick) {
    return (
      <Button
        type="button"
        variant="outline"
        size="xs"
        onClick={onClick}
        className={cn(
          "min-h-[26px] rounded px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider",
          baseClass
        )}
        title="Inspect provenance, sources, and formula"
      >
        {icon}
        <span>
          {label}
          {confText}
        </span>
      </Button>
    );
  }

  return (
    <Badge
      variant="outline"
      className={cn(
        "min-h-[24px] rounded px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider",
        baseClass
      )}
    >
      {icon}
      <span>
        {label}
        {confText}
      </span>
    </Badge>
  );
}
