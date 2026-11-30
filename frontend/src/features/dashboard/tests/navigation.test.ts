import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AppHeader } from "@/src/features/shared/components/AppHeader";

describe("AppHeader shared navigation", () => {
  it("renders Primary navigation links for Map and Dashboard with active map state", () => {
    const html = renderToStaticMarkup(
      createElement(AppHeader, {
        activeRoute: "map",
        actions: createElement("button", { type: "button" }, "Reset view"),
        headerActions: createElement("span", null, "Sign in"),
      }),
    );

    expect(html).toContain('<nav aria-label="Primary"');
    expect(html).toContain('href="/"');
    expect(html).toContain('href="/dashboard"');
    expect(html).toContain('aria-current="page"');
    expect(html).toContain("Map");
    expect(html).toContain("Dashboard");
    expect(html).toContain("Reset view");
    expect(html).toContain("Sign in");
    expect(html).toContain("<h1");
    expect(html).toContain("Seagrass Monitoring");
  });

  it("marks Dashboard as current page when activeRoute is dashboard and allows non-h1 brand", () => {
    const html = renderToStaticMarkup(
      createElement(AppHeader, {
        activeRoute: "dashboard",
        brandAsHeading: false,
      }),
    );

    expect(html).toMatch(/<a[^>]*aria-current="page"[^>]*href="\/dashboard"/);
    expect(html).not.toContain("<h1");
  });
});
