import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { DashboardWorkspace } from "@/src/features/dashboard/components/DashboardWorkspace";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/dashboard",
  useSearchParams: () => new URLSearchParams("province=81&from=2026-01-01&to=2026-03-31"),
}));

describe("DashboardWorkspace export slot", () => {
  it("renders ExportActions by default with active URL filter scope", () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    const html = renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(DashboardWorkspace),
      ),
    );

    queryClient.clear();

    expect(html).toContain('data-testid="dashboard-export-slot"');
    expect(html).toContain('data-testid="export-actions"');
    expect(html).toContain("Sites CSV");
    expect(html).toContain("Surveys CSV");
    expect(html).toContain("Sites GeoJSON");
    expect(html).toContain("Province 81");
    expect(html).toContain("2026-01-01 to 2026-03-31");
    const geoJsonButton =
      html.match(/<button[^>]*data-export-kind="sites-geojson"[^>]*>/)?.[0] ?? "";
    expect(geoJsonButton).not.toMatch(/\sdisabled(?:=""|=|\s|>)/);
  });
});
