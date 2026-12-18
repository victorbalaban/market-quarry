"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  createColumnHelper,
  createSortedRowModel,
  flexRender,
  rowSortingFeature,
  sortFns,
  tableFeatures,
  useTable,
  type SortingState,
} from "@tanstack/react-table";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  RotateCcw,
  Search,
  X,
} from "lucide-react";
import { DataIntegrityBadge } from "@/components/DataIntegrityBadge";
import { safeExternalHref } from "@/lib/utils";
import type { ProvenanceTarget } from "@/components/ProvenanceSheet";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  formatCurrencyAmount,
  getProductDisplayPrice,
  type DisplayCurrency,
  type TaxMode,
} from "@/lib/display-currency";
import type { ProductItem } from "@/lib/schema";

interface ProductsTableViewProps {
  products: ProductItem[];
  displayCurrency: DisplayCurrency;
  taxMode: TaxMode;
  fxRatesEur?: Record<string, number>;
  hasActiveGlobalFilters?: boolean;
  onResetGlobalFilters?: () => void;
  drilldownQuery?: { value: string; nonce: number } | null;
  onInspectProvenance: (target: ProvenanceTarget) => void;
}

const PAGE_SIZE = 50;

function SortIcon({ sorted }: { sorted: false | "asc" | "desc" }) {
  if (sorted === "asc") return <ArrowUp className="h-3 w-3 text-chart-1" aria-hidden="true" />;
  if (sorted === "desc") return <ArrowDown className="h-3 w-3 text-chart-1" aria-hidden="true" />;
  return <ArrowUpDown className="h-3 w-3 text-muted-foreground" aria-hidden="true" />;
}

const features = tableFeatures({
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  sortFns,
});

const columnHelper = createColumnHelper<typeof features, ProductItem>();

const CHANNEL_LABEL: Record<ProductItem["channelType"], string> = {
  independent_dtc: "DTC",
  marketplace: "Marketplace",
  price_comparator: "Comparator",
  social_commerce: "Social",
};

export function ProductsTableView({
  products,
  displayCurrency,
  taxMode,
  fxRatesEur,
  hasActiveGlobalFilters = false,
  onResetGlobalFilters,
  drilldownQuery,
  onInspectProvenance,
}: ProductsTableViewProps) {
  const [search, setSearch] = useState("");
  const [platformFilter, setPlatformFilter] = useState<string>("all");
  const [cmsFilter, setCmsFilter] = useState<string>("all");
  const [minRatingFilter, setMinRatingFilter] = useState<string>("all");
  const [minPrice, setMinPrice] = useState<string>("");
  const [maxPrice, setMaxPrice] = useState<string>("");
  const [pageIndex, setPageIndex] = useState(0);
  const [sorting, setSorting] = useState<SortingState>([
    { id: "reviewCount", desc: true },
  ]);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (drilldownQuery) {
      setSearch(drilldownQuery.value);
      setPageIndex(0);
    }
  }, [drilldownQuery]);

  // '/' shortcut focuses search input when no other input is focused
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      searchInputRef.current?.focus();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const platforms = useMemo(
    () => Array.from(new Set(products.map((p) => p.platform))).sort(),
    [products]
  );

  const cmsList = useMemo(
    () =>
      Array.from(
        new Set(
          products
            .map((p) => p.cmsPlatform)
            .filter((c): c is NonNullable<typeof c> => Boolean(c))
        )
      ).sort(),
    [products]
  );

  const minP = minPrice !== "" ? Number(minPrice) : null;
  const maxP = maxPrice !== "" ? Number(maxPrice) : null;
  const isRangeInvalid =
    minP !== null &&
    maxP !== null &&
    !Number.isNaN(minP) &&
    !Number.isNaN(maxP) &&
    minP > maxP;

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    const minR = minRatingFilter !== "all" ? Number(minRatingFilter) : null;

    return products.filter((p) => {
      if (platformFilter !== "all" && p.platform !== platformFilter) return false;
      if (cmsFilter !== "all" && p.cmsPlatform !== cmsFilter) return false;
      if (minR !== null && (p.rating === null || p.rating < minR)) return false;

      const dispPrice = getProductDisplayPrice(p, displayCurrency, taxMode, fxRatesEur);
      if (minP !== null && !Number.isNaN(minP) && dispPrice < minP) return false;
      if (maxP !== null && !Number.isNaN(maxP) && dispPrice > maxP) return false;

      if (q) {
        const haystack = `${p.title} ${p.brand} ${p.platform} ${p.cmsPlatform ?? ""} ${p.regionCode} ${p.countryCode} ${p.specs.join(" ")} ${p.trackingPixels.join(" ")}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [
    products,
    search,
    platformFilter,
    cmsFilter,
    minRatingFilter,
    minP,
    maxP,
    displayCurrency,
    taxMode,
    fxRatesEur,
  ]);

  // Reset to page 0 when filters change
  useEffect(() => {
    setPageIndex(0);
  }, [search, platformFilter, cmsFilter, minRatingFilter, minPrice, maxPrice, products.length]);

  const columns = useMemo(
    () =>
      columnHelper.columns([
        columnHelper.accessor("title", {
          header: ({ column }) => (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              aria-label="Sort by Product & Specs"
              onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
              className="-ml-1.5 h-auto px-1.5 py-1 text-[11px] font-medium uppercase tracking-wider text-muted-foreground hover:text-foreground"
            >
              <span>Product &amp; Specs</span>
              <SortIcon sorted={column.getIsSorted()} />
            </Button>
          ),
          cell: ({ row }) => {
            const item = row.original;
            const dispVal = getProductDisplayPrice(
              item,
              displayCurrency,
              taxMode,
              fxRatesEur
            );
            const cleanSpecs = item.specs
              .filter((s) => !s.startsWith("Native:") && !s.startsWith("CMS:"))
              .slice(0, 2);
            const metaParts = [
              item.brand,
              item.gtinEan ? `EAN ${item.gtinEan}` : null,
              ...cleanSpecs,
            ].filter(Boolean);
            return (
              <div className="max-w-[310px] space-y-1">
                <Button
                  type="button"
                  variant="link"
                  size="xs"
                  onClick={() =>
                    onInspectProvenance({
                      title: item.title,
                      subtitle: `${item.regionCode} · ${item.brand} · ${formatCurrencyAmount(
                        dispVal,
                        displayCurrency
                      )}`,
                      provenance: item.provenance,
                    })
                  }
                  className="line-clamp-2 h-auto w-full justify-start whitespace-normal p-0 text-left text-sm font-medium text-foreground hover:text-accent-foreground"
                >
                  {item.title}
                </Button>
                <div className="truncate text-[11px] text-muted-foreground">
                  {metaParts.join(" · ")}
                </div>
              </div>
            );
          },
        }),
        columnHelper.accessor("regionCode", {
          header: ({ column }) => (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              aria-label="Sort by Region & Channel"
              onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
              className="-ml-1.5 h-auto px-1.5 py-1 text-[11px] font-medium uppercase tracking-wider text-muted-foreground hover:text-foreground"
            >
              <span>Region / Channel</span>
              <SortIcon sorted={column.getIsSorted()} />
            </Button>
          ),
          cell: ({ row }) => {
            const item = row.original;
            const isDtc = item.channelType === "independent_dtc";
            return (
              <div className="space-y-1">
                <div className="flex items-center gap-1">
                  <Badge
                    variant="outline"
                    className="bg-muted/50 px-1.5 py-0 font-mono text-[11px] font-medium text-foreground"
                  >
                    {item.regionCode} · {item.countryCode}
                  </Badge>
                  <Badge
                    variant="outline"
                    className={`px-1.5 py-0 text-[11px] font-medium ${
                      isDtc
                        ? "border-accent-foreground/20 bg-accent/60 text-accent-foreground"
                        : item.channelType === "social_commerce"
                          ? "border-primary/25 bg-primary/10 text-primary"
                          : "bg-card text-muted-foreground"
                    }`}
                  >
                    {CHANNEL_LABEL[item.channelType]}
                  </Badge>
                </div>
                <div className="font-mono text-[11px] text-muted-foreground">
                  {item.platform}
                </div>
              </div>
            );
          },
        }),
        columnHelper.accessor("cmsPlatform", {
          header: "CMS & Stack",
          cell: ({ row }) => {
            const item = row.original;
            const pixels = item.trackingPixels ?? [];
            const ship = item.shippingSignals;
            const isDtc = item.channelType === "independent_dtc";
            const hasStack =
              Boolean(item.cmsPlatform) ||
              Boolean(ship?.codAvailable) ||
              Boolean(ship?.parcelLockerAvailable);

            return (
              <div className="max-w-[195px] space-y-1">
                {hasStack ? (
                  <div className="flex flex-wrap items-center gap-1">
                    {item.cmsPlatform ? (
                      <Badge
                        variant="outline"
                        className="bg-muted/50 px-1.5 py-0.5 text-[11px] font-medium text-foreground"
                      >
                        {item.cmsPlatform}
                      </Badge>
                    ) : null}
                    {ship?.codAvailable ? (
                      <Tooltip>
                        <TooltipTrigger
                          render={
                            <Badge
                              variant="outline"
                              className="cursor-help bg-card px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground"
                            />
                          }
                        >
                          COD
                        </TooltipTrigger>
                        <TooltipContent className="text-xs">
                          Cash on Delivery supported
                        </TooltipContent>
                      </Tooltip>
                    ) : null}
                    {ship?.parcelLockerAvailable ? (
                      <Tooltip>
                        <TooltipTrigger
                          render={
                            <Badge
                              variant="outline"
                              className="cursor-help bg-card px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground"
                            />
                          }
                        >
                          Locker
                        </TooltipTrigger>
                        <TooltipContent className="text-xs">
                          Parcel locker pickup supported
                        </TooltipContent>
                      </Tooltip>
                    ) : null}
                  </div>
                ) : null}
                {pixels.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-1">
                    {pixels.map((px) => (
                      <Badge
                        key={px}
                        variant="outline"
                        className="border-accent-foreground/20 bg-accent/60 px-1.5 py-0.5 text-[11px] text-accent-foreground"
                      >
                        {px.replace(" / gtag", "").replace(" Pixel", "")}
                      </Badge>
                    ))}
                  </div>
                ) : isDtc ? (
                  <span className="text-[11px] text-muted-foreground">
                    No pixels detected
                  </span>
                ) : !hasStack ? (
                  <span className="text-[11px] text-muted-foreground">—</span>
                ) : null}
              </div>
            );
          },
        }),
        columnHelper.accessor(
          (row) => getProductDisplayPrice(row, displayCurrency, taxMode, fxRatesEur),
          {
            id: "displayPrice",
            header: ({ column }) => (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                aria-label={`Sort by price in ${displayCurrency}`}
                onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
                className="ml-auto -mr-1.5 flex h-auto px-1.5 py-1 text-[11px] font-medium uppercase tracking-wider text-muted-foreground hover:text-foreground"
              >
                <span>
                  {displayCurrency} ({taxMode === "net" ? "Net" : "Gross"})
                </span>
                <SortIcon sorted={column.getIsSorted()} />
              </Button>
            ),
            cell: ({ row }) => {
              const item = row.original;
              const dispVal = getProductDisplayPrice(
                item,
                displayCurrency,
                taxMode,
                fxRatesEur
              );
              const rawPrice = item.rawPrice ?? item.nativePrice ?? item.price;
              const rawCur = item.rawCurrency ?? item.nativeCurrency ?? item.currency;
              return (
                <div className="text-right font-mono tabular-nums">
                  <div className="text-xs font-medium text-foreground">
                    {formatCurrencyAmount(dispVal, displayCurrency)}
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    {rawPrice.toFixed(2)} {rawCur}
                    {item.vatIncluded && item.vatRate > 0
                      ? ` (${Math.round(item.vatRate * 100)}% VAT)`
                      : ""}
                  </div>
                </div>
              );
            },
          }
        ),
        columnHelper.accessor("rating", {
          header: ({ column }) => (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              aria-label="Sort by Rating"
              onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
              className="ml-auto -mr-1.5 flex h-auto px-1.5 py-1 text-[11px] font-medium uppercase tracking-wider text-muted-foreground hover:text-foreground"
            >
              <span>Rating</span>
              <SortIcon sorted={column.getIsSorted()} />
            </Button>
          ),
          cell: ({ row }) => (
            <div className="text-right font-mono text-xs text-foreground/80 tabular-nums">
              {row.original.rating !== null ? row.original.rating.toFixed(1) : "—"}
            </div>
          ),
        }),
        columnHelper.accessor("reviewCount", {
          header: ({ column }) => (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              aria-label="Sort by Review Count"
              onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
              className="ml-auto -mr-1.5 flex h-auto px-1.5 py-1 text-[11px] font-medium uppercase tracking-wider text-muted-foreground hover:text-foreground"
            >
              <span>Reviews</span>
              <SortIcon sorted={column.getIsSorted()} />
            </Button>
          ),
          cell: ({ row }) => (
            <div className="text-right font-mono text-xs text-foreground/80 tabular-nums">
              {row.original.reviewCount.toLocaleString()}
            </div>
          ),
        }),
        columnHelper.display({
          id: "provenance",
          header: () => <div className="text-right">Evidence &amp; Ads</div>,
          cell: ({ row }) => {
            const item = row.original;
            const dispVal = getProductDisplayPrice(
              item,
              displayCurrency,
              taxMode,
              fxRatesEur
            );
            return (
              <div className="flex items-center justify-end gap-1.5">
                {item.metaAdLibraryUrl ? (
                  <Button
                    variant="outline"
                    size="xs"
                    nativeButton={false}
                    render={
                      <a
                        href={safeExternalHref(item.metaAdLibraryUrl)}
                        target="_blank"
                        rel="noopener noreferrer"
                      />
                    }
                    title="Inspect active campaigns in Meta Ad Library"
                    className="h-8 gap-1 border-accent-foreground/20 bg-accent/60 px-2 text-[11px] font-medium text-accent-foreground hover:bg-accent"
                  >
                    <span>Meta Ads</span>
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </Button>
                ) : null}
                <DataIntegrityBadge
                  dataType={item.dataType}
                  confidence={item.confidence}
                  onClick={() =>
                    onInspectProvenance({
                      title: item.title,
                      subtitle: `${item.regionCode} · ${item.brand} · ${formatCurrencyAmount(
                        dispVal,
                        displayCurrency
                      )}`,
                      provenance: item.provenance,
                    })
                  }
                />
                <Button
                  variant="outline"
                  size="icon-sm"
                  nativeButton={false}
                  render={
                    <a
                      href={safeExternalHref(item.url)}
                      target="_blank"
                      rel="noopener noreferrer"
                    />
                  }
                  title="Open listing URL"
                  aria-label={`Open ${item.title} listing`}
                  className="h-8 w-8 text-muted-foreground hover:text-accent-foreground"
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </div>
            );
          },
        }),
      ]),
    [displayCurrency, taxMode, fxRatesEur, onInspectProvenance]
  );

  const table = useTable(
    {
      features,
      data: filteredProducts,
      columns,
      state: { sorting },
      onSortingChange: setSorting,
    },
    (state) => ({ sorting: state.sorting })
  );

  const allRows = table.getRowModel().rows;
  const totalPages = Math.max(1, Math.ceil(allRows.length / PAGE_SIZE));
  const safePageIndex = Math.min(pageIndex, totalPages - 1);
  const pagedRows = useMemo(
    () =>
      allRows.slice(
        safePageIndex * PAGE_SIZE,
        safePageIndex * PAGE_SIZE + PAGE_SIZE
      ),
    [allRows, safePageIndex]
  );

  const hasLocalFilters =
    search.trim() !== "" ||
    platformFilter !== "all" ||
    cmsFilter !== "all" ||
    minRatingFilter !== "all" ||
    minPrice !== "" ||
    maxPrice !== "";

  const isDrilldownActive =
    Boolean(drilldownQuery?.value) && search === drilldownQuery?.value;

  const resetLocalFilters = () => {
    setSearch("");
    setPlatformFilter("all");
    setCmsFilter("all");
    setMinRatingFilter("all");
    setMinPrice("");
    setMaxPrice("");
  };

  const resetAllFilters = () => {
    resetLocalFilters();
    onResetGlobalFilters?.();
  };

  return (
    <div className="space-y-3">
      {/* Grouped Filter Toolbar */}
      <Card className="py-2.5 shadow-none">
        <CardContent className="space-y-2 px-3">
          <div className="flex flex-col justify-between gap-2.5 lg:flex-row lg:items-center">
            <div className="flex flex-1 flex-wrap items-center gap-2">
              {/* Group 1: Search */}
              <div className="relative min-w-[200px] flex-1 sm:max-w-[260px]">
                <Search
                  className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
                <Input
                  ref={searchInputRef}
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape" && search) {
                      e.stopPropagation();
                      setSearch("");
                    }
                  }}
                  placeholder="Search title, brand, EAN, pixels… (/)"
                  aria-label="Search listings by title, brand, EAN, or tracking pixels"
                  className="h-9 pr-8 pl-8 text-xs sm:h-8"
                />
                {search ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    onClick={() => setSearch("")}
                    aria-label="Clear search"
                    className="absolute top-1/2 right-1 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                ) : null}
              </div>

              <Separator orientation="vertical" className="hidden h-5 lg:block" />

              {/* Group 2: Facets (Platform, CMS, Rating) */}
              <div className="flex flex-wrap items-center gap-2">
                <Select
                  value={platformFilter}
                  onValueChange={(value) => setPlatformFilter(value ?? "all")}
                >
                  <SelectTrigger
                    size="sm"
                    aria-label="Filter by platform"
                    className="h-9 min-w-[140px] text-xs sm:h-8"
                  >
                    <SelectValue>
                      {platformFilter === "all"
                        ? "Platform: All"
                        : `Platform: ${platformFilter}`}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All platforms</SelectItem>
                    {platforms.map((p) => (
                      <SelectItem key={p} value={p}>
                        {p}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                {cmsList.length > 0 ? (
                  <Select
                    value={cmsFilter}
                    onValueChange={(value) => setCmsFilter(value ?? "all")}
                  >
                    <SelectTrigger
                      size="sm"
                      aria-label="Filter by CMS platform"
                      className="h-9 min-w-[115px] text-xs sm:h-8"
                    >
                      <SelectValue>
                        {cmsFilter === "all" ? "CMS: All" : `CMS: ${cmsFilter}`}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All CMS</SelectItem>
                      {cmsList.map((c) => (
                        <SelectItem key={c} value={c}>
                          {c}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : null}

                <Select
                  value={minRatingFilter}
                  onValueChange={(value) => setMinRatingFilter(value ?? "all")}
                >
                  <SelectTrigger
                    size="sm"
                    aria-label="Minimum rating"
                    className="h-9 min-w-[120px] text-xs sm:h-8"
                  >
                    <SelectValue>
                      {minRatingFilter === "all"
                        ? "Rating: Any"
                        : `Rating: ${minRatingFilter}★+`}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Any rating</SelectItem>
                    <SelectItem value="4.5">4.5★ &amp; up</SelectItem>
                    <SelectItem value="4.2">4.2★ &amp; up</SelectItem>
                    <SelectItem value="4.0">4.0★ &amp; up</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <Separator orientation="vertical" className="hidden h-5 lg:block" />

              {/* Group 3: Price Range */}
              <div className="flex items-center gap-1.5">
                <Input
                  type="number"
                  min={0}
                  value={minPrice}
                  onChange={(e) => setMinPrice(e.target.value)}
                  placeholder={`Min ${displayCurrency}`}
                  aria-label={`Minimum price in ${displayCurrency}`}
                  aria-invalid={isRangeInvalid}
                  className="h-9 w-28 text-xs tabular-nums sm:h-8"
                />
                <span className="text-muted-foreground">–</span>
                <Input
                  type="number"
                  min={0}
                  value={maxPrice}
                  onChange={(e) => setMaxPrice(e.target.value)}
                  placeholder={`Max ${displayCurrency}`}
                  aria-label={`Maximum price in ${displayCurrency}`}
                  aria-invalid={isRangeInvalid}
                  className="h-9 w-28 text-xs tabular-nums sm:h-8"
                />
              </div>

              {hasLocalFilters ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={resetLocalFilters}
                  className="h-9 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground sm:h-8"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                  <span>Clear table filters</span>
                </Button>
              ) : null}
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2 font-mono text-[11px] text-muted-foreground tabular-nums">
              {hasActiveGlobalFilters ? (
                <Badge variant="outline" className="font-sans text-[11px] font-normal">
                  Global filter active
                </Badge>
              ) : null}
              <span>
                {filteredProducts.length} / {products.length} listings
              </span>
            </div>
          </div>

          {isRangeInvalid || isDrilldownActive ? (
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              {isRangeInvalid ? (
                <span className="font-medium text-destructive">
                  Min price ({minPrice} {displayCurrency}) exceeds max price ({maxPrice}{" "}
                  {displayCurrency}).
                </span>
              ) : null}
              {isDrilldownActive ? (
                <Badge
                  variant="outline"
                  className="gap-1.5 border-accent-foreground/20 bg-accent/60 text-[11px] text-accent-foreground"
                >
                  <span>Filtered from Overview: &ldquo;{drilldownQuery?.value}&rdquo;</span>
                  <button
                    type="button"
                    onClick={() => setSearch("")}
                    aria-label="Dismiss Overview filter"
                    className="rounded-sm hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                </Badge>
              ) : null}
            </div>
          ) : null}
        </CardContent>
      </Card>

      {/* Mobile Card List (< md) */}
      <div className="space-y-2.5 md:hidden">
        {pagedRows.length > 0 ? (
          pagedRows.map((row) => {
            const item = row.original;
            const dispVal = getProductDisplayPrice(
              item,
              displayCurrency,
              taxMode,
              fxRatesEur
            );
            const rawPrice = item.rawPrice ?? item.nativePrice ?? item.price;
            const rawCur = item.rawCurrency ?? item.nativeCurrency ?? item.currency;
            return (
              <Card key={item.id} className="py-3 text-xs shadow-none">
                <CardContent className="space-y-2 px-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <Button
                      type="button"
                      variant="link"
                      onClick={() =>
                        onInspectProvenance({
                          title: item.title,
                          subtitle: `${item.regionCode} · ${item.brand} · ${formatCurrencyAmount(
                            dispVal,
                            displayCurrency
                          )}`,
                          provenance: item.provenance,
                        })
                      }
                      className="min-h-10 flex-1 justify-start whitespace-normal p-0 text-left text-xs font-medium text-foreground hover:text-accent-foreground"
                    >
                      {item.title}
                    </Button>
                    <div className="shrink-0 text-right font-mono tabular-nums">
                      <div className="font-semibold text-foreground">
                        {formatCurrencyAmount(dispVal, displayCurrency)}
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        {rawPrice.toFixed(2)} {rawCur}
                        {item.vatIncluded && item.vatRate > 0
                          ? ` (${Math.round(item.vatRate * 100)}% VAT)`
                          : ""}
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                    <span className="font-mono font-medium text-foreground/90">
                      {item.regionCode} · {CHANNEL_LABEL[item.channelType]}
                    </span>
                    <span>·</span>
                    <span>{item.platform}</span>
                    <span>·</span>
                    <span className="font-mono tabular-nums">
                      {item.rating !== null ? `${item.rating.toFixed(1)}★` : "—"} (
                      {item.reviewCount.toLocaleString()})
                    </span>
                    {item.cmsPlatform ? (
                      <>
                        <span>·</span>
                        <Badge variant="outline" className="px-1.5 py-0 text-[11px]">
                          {item.cmsPlatform}
                        </Badge>
                      </>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2">
                    <DataIntegrityBadge
                      dataType={item.dataType}
                      confidence={item.confidence}
                      onClick={() =>
                        onInspectProvenance({
                          title: item.title,
                          subtitle: `${item.regionCode} · ${item.brand} · ${formatCurrencyAmount(
                            dispVal,
                            displayCurrency
                          )}`,
                          provenance: item.provenance,
                        })
                      }
                    />
                    <div className="flex items-center gap-1.5">
                      {item.metaAdLibraryUrl ? (
                        <Button
                          variant="outline"
                          size="sm"
                          nativeButton={false}
                          render={
                            <a
                              href={safeExternalHref(item.metaAdLibraryUrl)}
                              target="_blank"
                              rel="noopener noreferrer"
                            />
                          }
                          className="h-9 gap-1 border-accent-foreground/20 bg-accent/60 px-2.5 text-[11px] font-medium text-accent-foreground"
                        >
                          <span>Meta Ads</span>
                          <ExternalLink className="h-3 w-3" aria-hidden="true" />
                        </Button>
                      ) : null}
                      <Button
                        variant="outline"
                        size="sm"
                        nativeButton={false}
                        render={
                          <a href={safeExternalHref(item.url)} target="_blank" rel="noopener noreferrer" />
                        }
                        className="h-9 gap-1 px-2.5 text-[11px]"
                      >
                        <span>Open listing</span>
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })
        ) : (
          <Card className="py-8 text-center text-xs text-muted-foreground shadow-none">
            <CardContent>
              <p>
                {isRangeInvalid
                  ? "Min price exceeds max price. Adjust your price range."
                  : "No listings match the current filters."}
              </p>
              {hasLocalFilters || hasActiveGlobalFilters ? (
                <Button
                  type="button"
                  size="sm"
                  onClick={resetAllFilters}
                  className="mt-3 h-9 px-3 text-xs"
                >
                  Reset all filters
                </Button>
              ) : null}
            </CardContent>
          </Card>
        )}
      </div>

      {/* Desktop TanStack Table (>= md) */}
      <Card className="hidden gap-0 overflow-hidden py-0 shadow-none md:block [&_[data-slot=table-container]]:max-h-[70vh] [&_[data-slot=table-container]]:overflow-auto">
        <Table>
          <TableHeader className="sticky top-0 z-10 bg-muted/90 backdrop-blur-xs">
            {table.getHeaderGroups().map((headerGroup) => (
              <TableRow
                key={headerGroup.id}
                className="bg-muted/60 hover:bg-muted/60"
              >
                {headerGroup.headers.map((header) => {
                  const sorted = header.column.getIsSorted();
                  return (
                    <TableHead
                      key={header.id}
                      aria-sort={
                        sorted === "asc"
                          ? "ascending"
                          : sorted === "desc"
                            ? "descending"
                            : header.column.getCanSort()
                              ? "none"
                              : undefined
                      }
                      className="h-9 px-3 text-[11px] font-medium uppercase tracking-wider text-muted-foreground"
                    >
                      {header.isPlaceholder
                        ? null
                        : flexRender(
                            header.column.columnDef.header,
                            header.getContext()
                          )}
                    </TableHead>
                  );
                })}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {pagedRows.length > 0 ? (
              pagedRows.map((row) => (
                <TableRow key={row.id}>
                  {row.getAllCells().map((cell) => (
                    <TableCell key={cell.id} className="px-3 py-2.5 align-top">
                      {flexRender(
                        cell.column.columnDef.cell,
                        cell.getContext()
                      )}
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : (
              <TableRow className="hover:bg-transparent">
                <TableCell
                  colSpan={columns.length}
                  className="py-10 text-center text-xs text-muted-foreground"
                >
                  <p>
                    {isRangeInvalid
                      ? "Min price exceeds max price. Adjust your price range."
                      : "No listings match the current filters."}
                  </p>
                  {hasLocalFilters || hasActiveGlobalFilters ? (
                    <Button
                      type="button"
                      size="sm"
                      onClick={resetAllFilters}
                      className="mt-3 h-8 px-3 text-xs"
                    >
                      Reset all filters
                    </Button>
                  ) : null}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </Card>

      {/* Pagination Bar (when > PAGE_SIZE rows) */}
      {totalPages > 1 ? (
        <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
          <span className="font-mono tabular-nums">
            Showing {safePageIndex * PAGE_SIZE + 1}–
            {Math.min((safePageIndex + 1) * PAGE_SIZE, allRows.length)} of{" "}
            {allRows.length}
          </span>
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={safePageIndex === 0}
              onClick={() => setPageIndex((p) => Math.max(0, p - 1))}
              className="h-8 gap-1 px-2 text-xs"
            >
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Prev</span>
            </Button>
            <span className="px-2 font-mono tabular-nums">
              {safePageIndex + 1} / {totalPages}
            </span>
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={safePageIndex >= totalPages - 1}
              onClick={() => setPageIndex((p) => Math.min(totalPages - 1, p + 1))}
              className="h-8 gap-1 px-2 text-xs"
            >
              <span>Next</span>
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
