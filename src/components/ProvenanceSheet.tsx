"use client";

import { ExternalLink, FileText, FlaskConical, Link2, Quote } from "lucide-react";
import { DataIntegrityBadge } from "@/components/DataIntegrityBadge";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Separator } from "@/components/ui/separator";
import type { Provenance } from "@/lib/schema";
import { safeExternalHref } from "@/lib/utils";

export interface ProvenanceTarget {
  title: string;
  subtitle?: string;
  provenance: Provenance;
}

interface ProvenanceSheetProps {
  target: ProvenanceTarget | null;
  onOpenChange: (open: boolean) => void;
}

function formatSourceUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.replace(/^www\./, "");
    const path = parsed.pathname === "/" ? "" : parsed.pathname;
    const combined = `${host}${path}${parsed.search}`;
    return combined.length > 72 ? `${combined.slice(0, 69)}...` : combined;
  } catch {
    return rawUrl.length > 72 ? `${rawUrl.slice(0, 69)}...` : rawUrl;
  }
}

export function ProvenanceSheet({ target, onOpenChange }: ProvenanceSheetProps) {
  const open = target !== null;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full overflow-y-auto border-l border-zinc-200 bg-white p-0 sm:max-w-lg"
      >
        {target ? (
          <div className="flex flex-col">
            <SheetHeader className="border-b border-zinc-200 px-5 py-4 pr-12">
              <div className="flex items-center gap-2">
                <DataIntegrityBadge
                  dataType={target.provenance.dataType}
                  confidence={target.provenance.confidence}
                />
                {target.provenance.sampleSize !== undefined ? (
                  <span className="font-mono text-[11px] text-zinc-500 tabular-nums">
                    n = {target.provenance.sampleSize}
                  </span>
                ) : null}
              </div>
              <SheetTitle className="mt-1.5 text-base font-semibold text-zinc-950">
                {target.title}
              </SheetTitle>
              {target.subtitle ? (
                <SheetDescription className="text-xs text-zinc-500">
                  {target.subtitle}
                </SheetDescription>
              ) : null}
            </SheetHeader>

            <div className="space-y-5 p-5 text-xs">
              <section className="space-y-1.5">
                <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                  <FileText className="h-3.5 w-3.5" />
                  <span>Methodology</span>
                </div>
                <p className="leading-relaxed text-zinc-700">
                  {target.provenance.methodology}
                </p>
              </section>

              {target.provenance.formula ? (
                <>
                  <Separator />
                  <section className="space-y-1.5">
                    <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                      <FlaskConical className="h-3.5 w-3.5 text-blue-600" />
                      <span>Formula</span>
                    </div>
                    <pre className="overflow-x-auto rounded-md border border-zinc-200 bg-zinc-50 p-3 font-mono text-[11px] leading-relaxed text-zinc-800 whitespace-pre-wrap">
                      {target.provenance.formula}
                    </pre>
                  </section>
                </>
              ) : null}

              <Separator />

              <section className="space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                    <Link2 className="h-3.5 w-3.5" />
                    <span>Source Evidence URLs</span>
                  </div>
                  <span className="font-mono text-[11px] text-zinc-500 tabular-nums">
                    {target.provenance.sourceUrls.length}
                  </span>
                </div>
                {target.provenance.sourceUrls.length > 0 ? (
                  <ul className="space-y-1.5">
                    {target.provenance.sourceUrls.map((url) => (
                      <li key={url}>
                        <a
                          href={safeExternalHref(url)}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={url}
                          className="flex items-center justify-between gap-2 rounded-md border border-zinc-200 bg-zinc-50/70 px-3 py-2 font-mono text-[11px] text-zinc-700 transition-colors hover:border-zinc-300 hover:bg-zinc-100 hover:text-blue-700"
                        >
                          <span className="truncate">{formatSourceUrl(url)}</span>
                          <ExternalLink className="h-3 w-3 shrink-0 text-zinc-500" />
                        </a>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-zinc-500">No direct URLs attached.</p>
                )}
              </section>

              {target.provenance.quotes.length > 0 ? (
                <>
                  <Separator />
                  <section className="space-y-2">
                    <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                      <Quote className="h-3.5 w-3.5" />
                      <span>Verbatim Quotes</span>
                    </div>
                    <div className="space-y-2">
                      {target.provenance.quotes.map((q, idx) => (
                        <blockquote
                          key={`${q.url}-${idx}`}
                          className="rounded-md border border-zinc-200 bg-zinc-50 p-3"
                        >
                          <p className="leading-relaxed text-zinc-800">
                            &ldquo;{q.quote}&rdquo;
                          </p>
                          <footer className="mt-2 flex items-center justify-between text-[11px] text-zinc-500">
                            <span>
                              {q.author} · {q.platform}
                            </span>
                            <a
                              href={safeExternalHref(q.url)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-blue-600 hover:underline"
                            >
                              <span>Source</span>
                              <ExternalLink className="h-2.5 w-2.5" />
                            </a>
                          </footer>
                        </blockquote>
                      ))}
                    </div>
                  </section>
                </>
              ) : null}
            </div>
          </div>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
