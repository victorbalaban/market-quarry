import Image from "next/image";
import Link from "next/link";
import { Database } from "lucide-react";

interface AppShellProps {
  children: React.ReactNode;
  breadcrumb?: string;
}

export function AppShell({ children, breadcrumb }: AppShellProps) {
  const isHome = !breadcrumb;

  return (
    <div className="min-h-screen bg-zinc-50 text-zinc-950">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-2 focus:z-50 focus:rounded-md focus:border focus:border-zinc-300 focus:bg-white focus:px-3 focus:py-1.5 focus:text-xs focus:font-medium focus:text-zinc-950 focus:shadow-sm"
      >
        Skip to main content
      </a>
      <header className="sticky top-0 z-30 border-b border-zinc-200 bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex h-12 max-w-[1380px] items-center justify-between px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3 text-sm">
            <Link
              href="/"
              className="flex shrink-0 items-center gap-2 font-semibold tracking-tight text-zinc-950 hover:text-zinc-700"
            >
              <Image
                src="/logo.svg"
                alt=""
                width={22}
                height={22}
                priority
                className="h-[22px] w-[22px] shrink-0"
              />
              <span>Market<span className="text-blue-600">Quarry</span></span>
            </Link>
            {breadcrumb ? (
              <>
                <span aria-hidden="true" className="text-zinc-400">
                  /
                </span>
                <span className="max-w-[360px] truncate text-xs font-medium text-zinc-600">
                  {breadcrumb}
                </span>
              </>
            ) : null}
          </div>

          <div className="flex shrink-0 items-center gap-4">
            <span className="hidden items-center gap-1.5 text-[11px] font-mono text-zinc-600 sm:inline-flex">
              <Database aria-hidden="true" className="h-3 w-3 text-blue-600" />
              <span>data/market.db</span>
            </span>
            <nav aria-label="Primary">
              <Link
                href="/"
                aria-current={isHome ? "page" : undefined}
                className={`text-xs font-medium transition-colors ${
                  isHome
                    ? "text-zinc-950 underline decoration-zinc-400 underline-offset-4"
                    : "text-zinc-600 hover:text-zinc-950"
                }`}
              >
                All Runs
              </Link>
            </nav>
          </div>
        </div>
      </header>
      <main id="main-content" className="mx-auto max-w-[1380px] px-4 py-6 sm:px-6">
        {children}
      </main>
    </div>
  );
}
