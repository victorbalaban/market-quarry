"use client";

import { useMemo, useState } from "react";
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
import { ArrowDown, ArrowUp, ArrowUpDown, ExternalLink, RotateCcw, Search } from "lucide-react";
import { DataIntegrityBadge } from "@/components/DataIntegrityBadge";
import type { ProvenanceTarget } from "@/components/ProvenanceSheet";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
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
  onInspectProvenance: (target: ProvenanceTarget) => void;
}

function SortIcon({ sorted }: { sorted: false | "asc" | "desc" }) {
  if (sorted === "asc") return <ArrowUp className="h-3 w-3 text-blue-600" />;
  if (sorted === "desc") return <ArrowDown className="h-3 w-3 text-blue-600" />;
  return <ArrowUpDown className="h-3 w-3 text-zinc-400" />;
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
};

export function ProductsTableView({
  products,
  displayCurrency,
  taxMode,
  fxRatesEur,
  hasActiveGlobalFilters = false,
  onResetGlobalFilters,
  onInspectProvenance,
}: ProductsTableViewProps) {
  const [search, setSearch] = useState("");
  const [platformFilter, setPlatformFilter] = useState<string>("all");
  const [cmsFilter, setCmsFilter] = useState<string>("all");
  const [minRatingFilter, setMinRatingFilter] = useState<string>("all");
  const [minPrice, setMinPrice] = useState<string>("");
  const [maxPrice, setMaxPrice] = useState<string>("");
  const [sorting, setSorting] = useState<SortingState>([
    { id: "reviewCount", desc: true },
  ]);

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

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    const minP = minPrice !== "" ? Number(minPrice) : null;
    const maxP = maxPrice !== "" ? Number(maxPrice) : null;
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
    minPrice,
    maxPrice,
    displayCurrency,
    taxMode,
    fxRatesEur,
  ]);

  const columns = useMemo(
    () =>
      columnHelper.columns([
        columnHelper.accessor("title", {
          header: ({ column }) => (
            <button
              type="button"
              onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
              className="inline-flex items-center gap-1 hover:text-zinc-950"
            >
              <span>Product &amp; Specs</span>
              <SortIcon sorted={column.getIsSorted()} />
            </button>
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
                <button
                  type="button"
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
                  className="block w-full truncate text-left font-medium text-zinc-950 transition-colors hover:text-blue-700 focus-visible:outline-none focus-visible:underline"
                  title={`${item.title} — click to inspect provenance`}
                >
                  {item.title}
                </button>
                <div className="truncate text-[11px] text-zinc-600">
                  {metaParts.join(" · ")}
                </div>
              </div>
            );
          },
        }),
        columnHelper.accessor("regionCode", {
          header: "Region / Channel",
          cell: ({ row }) => {
            const item = row.original;
            const isDtc = item.channelType === "independent_dtc";
            return (
              <div className="space-y-1">
                <div className="flex items-center gap-1">
                  <Badge
                    variant="outline"
                    className="border-zinc-200 bg-zinc-50 px-1.5 py-0 font-mono text-[10px] font-medium text-zinc-800"
                  >
                    {item.regionCode} · {item.countryCode}
                  </Badge>
                  <Badge
                    variant="outline"
                    className={`px-1.5 py-0 text-[10px] font-medium ${
                      isDtc
                        ? "border-blue-200 bg-blue-50 text-blue-700"
                        : "border-zinc-200 bg-white text-zinc-600"
                    }`}
                  >
                    {CHANNEL_LABEL[item.channelType]}
                  </Badge>
                </div>
                <div className="font-mono text-[10px] text-zinc-500">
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
            return (
              <div className="max-w-[190px] space-y-1">
                <div className="flex flex-wrap items-center gap-1">
                  {item.cmsPlatform ? (
                    <span className="rounded border border-zinc-200 bg-zinc-50 px-1.5 py-0.2 text-[10px] font-medium text-zinc-800">
                      {item.cmsPlatform}
                    </span>
                  ) : null}
                  {ship?.codAvailable ? (
                    <span className="rounded border border-zinc-200 bg-white px-1 py-0.2 font-mono text-[10px] text-zinc-600">
                      COD
                    </span>
                  ) : null}
                  {ship?.parcelLockerAvailable ? (
                    <span className="rounded border border-zinc-200 bg-white px-1 py-0.2 font-mono text-[10px] text-zinc-600">
                      Locker
                    </span>
                  ) : null}
                </div>
                {pixels.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-1">
                    {pixels.map((px) => (
                      <span
                        key={px}
                        className="rounded border border-blue-100 bg-blue-50/70 px-1.5 py-0.2 text-[10px] text-blue-700"
                      >
                        {px.replace(" / gtag", "").replace(" Pixel", "")}
                      </span>
                    ))}
                  </div>
                ) : (
                  <span className="text-[11px] text-zinc-500">No pixels detected</span>
                )}
              </div>
            );
          },
        }),
        columnHelper.accessor(
          (row) => getProductDisplayPrice(row, displayCurrency, taxMode, fxRatesEur),
          {
            id: "displayPrice",
            header: ({ column }) => (
              <button
                type="button"
                onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
                className="ml-auto inline-flex items-center gap-1 hover:text-zinc-950"
              >
                <span>
                  {displayCurrency} ({taxMode === "net" ? "Net" : "Gross"})
                </span>
                <SortIcon sorted={column.getIsSorted()} />
              </button>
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
                  <div className="text-xs font-medium text-zinc-950">
                    {formatCurrencyAmount(dispVal, displayCurrency)}
                  </div>
                  <div className="text-[10px] text-zinc-500">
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
            <button
              type="button"
              onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
              className="ml-auto inline-flex items-center gap-1 hover:text-zinc-950"
            >
              <span>Rating</span>
              <SortIcon sorted={column.getIsSorted()} />
            </button>
          ),
          cell: ({ row }) => (
            <div className="text-right font-mono text-xs text-zinc-700 tabular-nums">
              {row.original.rating !== null ? row.original.rating.toFixed(1) : "—"}
            </div>
          ),
        }),
        columnHelper.accessor("reviewCount", {
          header: ({ column }) => (
            <button
              type="button"
              onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
              className="ml-auto inline-flex items-center gap-1 hover:text-zinc-950"
            >
              <span>Reviews</span>
              <SortIcon sorted={column.getIsSorted()} />
            </button>
          ),
          cell: ({ row }) => (
            <div className="text-right font-mono text-xs text-zinc-700 tabular-nums">
              {row.original.reviewCount.toLocaleString()}
            </div>
          ),
        }),
        columnHelper.display({
          id: "provenance",
          header: "Evidence & Ads",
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
                  <a
                    href={item.metaAdLibraryUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex h-8 items-center gap-1 rounded border border-blue-200 bg-blue-50 px-2 text-[10px] font-medium text-blue-700 transition-colors hover:bg-blue-100"
                    title="Inspect active campaigns in Meta Ad Library"
                  >
                    <span>Meta Ads</span>
                    <ExternalLink className="h-2.5 w-2.5" />
                  </a>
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
                <a
                  href={item.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-8 w-8 items-center justify-center rounded border border-zinc-200 text-zinc-600 transition-colors hover:border-zinc-300 hover:text-blue-600"
                  title="Open listing URL"
                  aria-label={`Open ${item.title} listing`}
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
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

  const hasLocalFilters =
    search.trim() !== "" ||
    platformFilter !== "all" ||
    cmsFilter !== "all" ||
    minRatingFilter !== "all" ||
    minPrice !== "" ||
    maxPrice !== "";

  const resetAllFilters = () => {
    setSearch("");
    setPlatformFilter("all");
    setCmsFilter("all");
    setMinRatingFilter("all");
    setMinPrice("");
    setMaxPrice("");
    onResetGlobalFilters?.();
  };

  return (
    <div className="space-y-3">
      {/* Toolbar */}
      <div className="flex flex-col justify-between gap-3 rounded-lg border border-zinc-200 bg-white p-3 lg:flex-row lg:items-center">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1 sm:max-w-[250px]">
            <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-zinc-500" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search title, brand, CMS, pixels..."
              aria-label="Search listings"
              className="h-9 border-zinc-200 pl-8 text-xs sm:h-8"
            />
          </div>

          <Select
            value={platformFilter}
            onValueChange={(val) => setPlatformFilter(val ?? "all")}
          >
            <SelectTrigger
              size="sm"
              aria-label="Filter by platform"
              className="h-9 min-w-[140px] border-zinc-200 text-xs sm:h-8"
            >
              <SelectValue placeholder="All Platforms">
                {platformFilter === "all" ? "Platform: All" : platformFilter}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Platforms</SelectItem>
              {platforms.map((plat) => (
                <SelectItem key={plat} value={plat}>
                  {plat}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {cmsList.length > 0 ? (
            <Select
              value={cmsFilter}
              onValueChange={(val) => setCmsFilter(val ?? "all")}
            >
              <SelectTrigger
                size="sm"
                aria-label="Filter by CMS"
                className="h-9 min-w-[125px] border-zinc-200 text-xs sm:h-8"
              >
                <SelectValue placeholder="All CMS">
                  {cmsFilter === "all" ? "CMS: All" : cmsFilter}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All CMS</SelectItem>
                {cmsList.map((cms) => (
                  <SelectItem key={cms} value={cms}>
                    {cms}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}

          <Select
            value={minRatingFilter}
            onValueChange={(val) => setMinRatingFilter(val ?? "all")}
          >
            <SelectTrigger
              size="sm"
              aria-label="Filter by minimum rating"
              className="h-9 min-w-[120px] border-zinc-200 text-xs sm:h-8"
            >
              <SelectValue placeholder="Any Rating">
                {minRatingFilter === "all" ? "Rating: Any" : `${minRatingFilter}+ Stars`}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Any Rating</SelectItem>
              <SelectItem value="4.5">4.5+ Stars</SelectItem>
              <SelectItem value="4.3">4.3+ Stars</SelectItem>
              <SelectItem value="4.0">4.0+ Stars</SelectItem>
            </SelectContent>
          </Select>

          <div className="flex items-center gap-1.5">
            <Input
              type="number"
              min={0}
              value={minPrice}
              onChange={(e) => setMinPrice(e.target.value)}
              placeholder={`Min ${displayCurrency}`}
              aria-label={`Minimum price in ${displayCurrency}`}
              className="h-9 w-24 border-zinc-200 font-mono text-xs tabular-nums sm:h-8 sm:w-22"
            />
            <span className="text-xs text-zinc-500">–</span>
            <Input
              type="number"
              min={0}
              value={maxPrice}
              onChange={(e) => setMaxPrice(e.target.value)}
              placeholder={`Max ${displayCurrency}`}
              aria-label={`Maximum price in ${displayCurrency}`}
              className="h-9 w-24 border-zinc-200 font-mono text-xs tabular-nums sm:h-8 sm:w-22"
            />
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 lg:justify-end">
          {hasLocalFilters ? (
            <button
              type="button"
              onClick={resetAllFilters}
              className="inline-flex h-8 items-center gap-1 rounded border border-zinc-200 bg-zinc-50 px-2.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Clear table filters</span>
            </button>
          ) : null}
          <span className="font-mono text-xs text-zinc-600 tabular-nums">
            {filteredProducts.length} / {products.length} listings
          </span>
        </div>
      </div>

      {/* Mobile Card List (< md) */}
      <div className="space-y-2.5 md:hidden">
        {table.getRowModel().rows.length > 0 ? (
          table.getRowModel().rows.map((row) => {
            const item = row.original;
            const dispVal = getProductDisplayPrice(
              item,
              displayCurrency,
              taxMode,
              fxRatesEur
            );
            return (
              <div
                key={item.id}
                className="rounded-lg border border-zinc-200 bg-white p-3.5 text-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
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
                    className="text-left font-medium text-zinc-950 hover:text-blue-700"
                  >
                    {item.title}
                  </button>
                  <div className="shrink-0 text-right font-mono font-semibold text-zinc-950 tabular-nums">
                    {formatCurrencyAmount(dispVal, displayCurrency)}
                  </div>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-600">
                  <span className="font-mono font-medium text-zinc-800">
                    {item.regionCode} · {CHANNEL_LABEL[item.channelType]}
                  </span>
                  <span>·</span>
                  <span>{item.platform}</span>
                  <span>·</span>
                  <span className="font-mono tabular-nums">
                    {item.rating !== null ? `${item.rating.toFixed(1)}★` : "—"} (
                    {item.reviewCount.toLocaleString()})
                  </span>
                </div>
                <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-zinc-100 pt-2">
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
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex h-8 items-center gap-1 rounded border border-zinc-200 px-2.5 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50"
                  >
                    <span>Open listing</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </div>
            );
          })
        ) : (
          <div className="rounded-lg border border-zinc-200 bg-white p-8 text-center text-xs text-zinc-600">
            <p>No listings match the current filters.</p>
            {hasLocalFilters || hasActiveGlobalFilters ? (
              <button
                type="button"
                onClick={resetAllFilters}
                className="mt-3 inline-flex h-9 items-center rounded-md bg-zinc-900 px-3 text-xs font-medium text-white"
              >
                Reset all filters
              </button>
            ) : null}
          </div>
        )}
      </div>

      {/* Desktop TanStack Table (>= md) */}
      <div className="hidden overflow-hidden rounded-lg border border-zinc-200 bg-white md:block">
        <div className="max-h-[70vh] overflow-auto">
          <Table>
            <TableHeader className="sticky top-0 z-10 bg-zinc-50/95 backdrop-blur-xs">
              {table.getHeaderGroups().map((headerGroup) => (
                <TableRow
                  key={headerGroup.id}
                  className="border-zinc-200 bg-zinc-50/80 hover:bg-zinc-50/80"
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
                        className="h-9 px-3 text-[11px] font-medium uppercase tracking-wider text-zinc-600"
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
              {table.getRowModel().rows.length > 0 ? (
                table.getRowModel().rows.map((row) => (
                  <TableRow
                    key={row.id}
                    className="border-zinc-100 hover:bg-zinc-50/80"
                  >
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
                <TableRow>
                  <TableCell
                    colSpan={columns.length}
                    className="py-10 text-center text-xs text-zinc-600"
                  >
                    <p>No listings match the current filters.</p>
                    {hasLocalFilters || hasActiveGlobalFilters ? (
                      <button
                        type="button"
                        onClick={resetAllFilters}
                        className="mt-3 inline-flex h-8 items-center rounded-md bg-zinc-900 px-3 text-xs font-medium text-white hover:bg-zinc-800"
                      >
                        Reset all filters
                      </button>
                    ) : null}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </div>
    </div>
  );
}
