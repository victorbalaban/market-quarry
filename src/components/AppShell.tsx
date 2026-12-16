import Image from "next/image";
import Link from "next/link";
import { Home } from "lucide-react";
import { Button } from "@/components/ui/button";

interface AppShellProps {
  children: React.ReactNode;
  breadcrumb?: string;
}

export function AppShell({ children, breadcrumb }: AppShellProps) {
  const isHome = !breadcrumb;

  return (
    <div className="min-h-screen bg-background text-foreground">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-2 focus:z-50 focus:rounded-md focus:border focus:border-border focus:bg-card focus:px-3 focus:py-1.5 focus:text-xs focus:font-medium focus:text-foreground focus:shadow-sm"
      >
        Skip to main content
      </a>
      <header className="sticky top-0 z-30 border-b border-border bg-card/95 backdrop-blur-sm">
        <div className="mx-auto flex h-12 max-w-[1380px] items-center justify-between px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3 text-sm">
            <Link
              href="/"
              className="flex h-7 shrink-0 items-center gap-2 rounded-md font-semibold tracking-tight text-foreground outline-none hover:text-foreground/80 focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <Image
                src="/logo.svg"
                alt=""
                width={22}
                height={22}
                priority
                className="h-[22px] w-[22px] shrink-0"
              />
              <span>
                Market<span className="text-ring">Quarry</span>
              </span>
            </Link>
            {breadcrumb ? (
              <>
                <span aria-hidden="true" className="text-muted-foreground/60">
                  /
                </span>
                <span className="max-w-[360px] truncate text-xs font-medium text-muted-foreground">
                  {breadcrumb}
                </span>
              </>
            ) : null}
          </div>

          <nav aria-label="Primary" className="flex shrink-0 items-center gap-2">
            <Button
              variant={isHome ? "secondary" : "outline"}
              size="sm"
              nativeButton={false}
              render={<Link href="/" aria-current={isHome ? "page" : undefined} />}
            >
              <Home aria-hidden="true" data-icon="inline-start" />
              All Runs
            </Button>
          </nav>
        </div>
      </header>
      <main id="main-content" className="mx-auto max-w-[1380px] px-4 py-6 sm:px-6">
        {children}
      </main>
    </div>
  );
}
