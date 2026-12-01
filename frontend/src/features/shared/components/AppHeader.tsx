import Link from "next/link";
import type { ReactNode } from "react";

export type AppRoute = "map" | "dashboard";

export interface AppHeaderProps {
  activeRoute: AppRoute;
  brandAsHeading?: boolean;
  actions?: ReactNode;
  headerActions?: ReactNode;
}

const NAV_ITEMS: ReadonlyArray<{ route: AppRoute; href: string; label: string }> = [
  { route: "map", href: "/", label: "Map" },
  { route: "dashboard", href: "/dashboard", label: "Dashboard" },
];

/** Shared top navigation bar linking the Map workspace and Analytics Dashboard. */
export function AppHeader({
  activeRoute,
  brandAsHeading = true,
  actions,
  headerActions,
}: AppHeaderProps) {
  const BrandTag = brandAsHeading ? "h1" : "span";

  return (
    <header className="z-20 flex min-h-13 shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-b border-[#CFDDE0] bg-[#FAFCFC] px-3 py-1.5 sm:px-4">
      <div className="flex min-w-0 flex-wrap items-center gap-2 sm:gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <span
            aria-hidden="true"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#0B6E4F] text-white"
          >
            <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.75">
              <path
                d="M10 17V9m0 0C10 5.5 7.5 3.5 5 3c0 3 1.5 5.5 5 6zm0 0c0-3 2-5.5 5-6 0 3-1.5 5.5-5 6zm-4 8h8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
          <BrandTag className="truncate text-sm font-semibold tracking-tight text-[#0F292E] sm:text-base">
            Seagrass Monitoring
          </BrandTag>
        </div>

        <nav aria-label="Primary" className="flex items-center gap-1 rounded-lg border border-[#CFDDE0] bg-white p-0.5">
          {NAV_ITEMS.map((item) => {
            const isActive = activeRoute === item.route;
            return (
              <Link
                key={item.route}
                href={item.href}
                aria-current={isActive ? "page" : undefined}
                className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0D6E6E] ${
                  isActive
                    ? "bg-[#0D6E6E] text-white"
                    : "text-[#0F292E] hover:bg-[#EDF4F5]"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="flex min-w-0 flex-wrap items-center gap-1.5 sm:gap-2">
        {actions}
        {headerActions}
      </div>
    </header>
  );
}
