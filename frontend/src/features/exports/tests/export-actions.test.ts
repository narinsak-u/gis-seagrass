import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiClientError } from "@/src/lib/api";
import {
  registerSurveyCacheCleanup,
  useAuthStore,
} from "@/src/features/auth/auth-store";
import { ExportActions, ExportActionsView } from "../components/ExportActions";
import {
  executeExportDownload,
  formatExportErrorMessage,
  type ExportKind,
} from "../export-workflow";

function setAuthenticatedSession(token = "valid-token", role: "viewer" | "editor" | "admin" = "viewer") {
  useAuthStore.setState((state) => ({
    status: "authenticated",
    token,
    user: { email: `${role}@example.test`, role },
    error: null,
    signInOpen: false,
    sessionEpoch: state.sessionEpoch + 1,
  }));
}

beforeEach(() => {
  useAuthStore.getState().logout();
  useAuthStore.getState().clearError();
});

describe("executeExportDownload workflow", () => {
  it("prompts sign-in without calling API when signed-out user triggers Surveys CSV", async () => {
    const downloadSurveysCsv = vi.fn();

    const result = await executeExportDownload({
      kind: "surveys-csv",
      filters: { province: "81", from: "2026-01-01", to: "2026-03-31" },
      token: useAuthStore.getState().token,
      sessionEpoch: useAuthStore.getState().sessionEpoch,
      onRequireSignIn: () => useAuthStore.getState().setSignInOpen(true),
      onUnauthorized: useAuthStore.getState().handleUnauthorized,
      clients: {
        downloadSitesCsv: vi.fn(),
        downloadSurveysCsv,
        downloadSitesGeoJson: vi.fn(),
      },
    });

    expect(downloadSurveysCsv).not.toHaveBeenCalled();
    expect(useAuthStore.getState().signInOpen).toBe(true);
    expect(result.status).toBe("auth_required");
  });

  it("passes explicit in-memory token to Surveys CSV and handles 401 via handleUnauthorized with epoch guard without losing public dashboard state", async () => {
    setAuthenticatedSession("session-token-1", "viewer");
    const epochAtStart = useAuthStore.getState().sessionEpoch;
    const queryClient = new QueryClient();
    queryClient.setQueryData(["dashboard", "summary", "81", "default", "default"], {
      activeSites: 5,
    });
    queryClient.setQueryData(["surveys", "list", "TRG-01"], { items: [] });
    const unregister = registerSurveyCacheCleanup(() => {
      queryClient.removeQueries({ queryKey: ["surveys"] });
    });

    const downloadSurveysCsv = vi.fn().mockRejectedValue(
      new ApiClientError(401, "UNAUTHORIZED", "Token expired"),
    );

    try {
      const result = await executeExportDownload({
        kind: "surveys-csv",
        filters: { province: "81", from: "", to: "" },
        token: useAuthStore.getState().token,
        sessionEpoch: epochAtStart,
        onRequireSignIn: () => useAuthStore.getState().setSignInOpen(true),
        onUnauthorized: useAuthStore.getState().handleUnauthorized,
        clients: {
          downloadSitesCsv: vi.fn(),
          downloadSurveysCsv,
          downloadSitesGeoJson: vi.fn(),
        },
      });

      expect(downloadSurveysCsv).toHaveBeenCalledWith(
        expect.objectContaining({
          province: "81",
          token: "session-token-1",
        }),
      );
      expect(result).toEqual({
        status: "unauthorized",
        kind: "surveys-csv",
        message: "Token expired",
      });
      expect(useAuthStore.getState()).toMatchObject({
        status: "anonymous",
        token: null,
        user: null,
        signInOpen: true,
        error: { status: 401, code: "UNAUTHORIZED" },
      });
      expect(
        queryClient.getQueryData(["dashboard", "summary", "81", "default", "default"]),
      ).toEqual({ activeSites: 5 });
      expect(queryClient.getQueryData(["surveys", "list", "TRG-01"])).toBeUndefined();
    } finally {
      unregister();
      queryClient.clear();
    }

    // Stale 401 from an older sessionEpoch must NOT clear a newer session
    setAuthenticatedSession("session-token-2", "admin");
    const newerEpoch = useAuthStore.getState().sessionEpoch;
    const staleSurveysDownload = vi.fn().mockRejectedValue(
      new ApiClientError(401, "UNAUTHORIZED", "Old token expired"),
    );

    await executeExportDownload({
      kind: "surveys-csv",
      filters: { province: "81", from: "", to: "" },
      token: "session-token-1",
      sessionEpoch: epochAtStart,
      onRequireSignIn: () => useAuthStore.getState().setSignInOpen(true),
      onUnauthorized: useAuthStore.getState().handleUnauthorized,
      clients: {
        downloadSitesCsv: vi.fn(),
        downloadSurveysCsv: staleSurveysDownload,
        downloadSitesGeoJson: vi.fn(),
      },
    });

    expect(useAuthStore.getState()).toMatchObject({
      status: "authenticated",
      token: "session-token-2",
      sessionEpoch: newerEpoch,
      signInOpen: false,
    });
  });

  it("preserves authenticated session on 403 FORBIDDEN and formats 413 EXPORT_LIMIT_EXCEEDED clearly", async () => {
    setAuthenticatedSession("admin-token", "admin");

    const forbiddenResult = await executeExportDownload({
      kind: "surveys-csv",
      filters: { province: "", from: "", to: "" },
      token: useAuthStore.getState().token,
      sessionEpoch: useAuthStore.getState().sessionEpoch,
      onRequireSignIn: () => useAuthStore.getState().setSignInOpen(true),
      onUnauthorized: useAuthStore.getState().handleUnauthorized,
      clients: {
        downloadSitesCsv: vi.fn(),
        downloadSurveysCsv: vi.fn().mockRejectedValue(
          new ApiClientError(403, "FORBIDDEN", "Insufficient role"),
        ),
        downloadSitesGeoJson: vi.fn(),
      },
    });

    expect(forbiddenResult).toEqual({
      status: "error",
      kind: "surveys-csv",
      message: "Insufficient role",
    });
    expect(useAuthStore.getState().status).toBe("authenticated");

    const limitCsvResult = await executeExportDownload({
      kind: "sites-csv",
      filters: { province: "", from: "", to: "" },
      token: null,
      sessionEpoch: 0,
      onRequireSignIn: vi.fn(),
      onUnauthorized: vi.fn(),
      clients: {
        downloadSitesCsv: vi.fn().mockRejectedValue(
          new ApiClientError(413, "EXPORT_LIMIT_EXCEEDED", "Export limit exceeded", {
            limit: 10000,
          }),
        ),
        downloadSurveysCsv: vi.fn(),
        downloadSitesGeoJson: vi.fn(),
      },
    });

    expect(limitCsvResult).toMatchObject({
      status: "error",
      kind: "sites-csv",
      message: expect.stringMatching(/10,000 rows[\s\S]*narrow/i),
    });

    const geoJsonLimitMessage = formatExportErrorMessage(
      "sites-geojson",
      new ApiClientError(413, "EXPORT_LIMIT_EXCEEDED", "Export limit exceeded", {
        limit: 2000,
      }),
    );
    expect(geoJsonLimitMessage).toContain("2,000 Sites");
  });

  it("requires a Province filter before requesting Sites GeoJSON and returns downloaded filename on success", async () => {
    const downloadSitesGeoJson = vi.fn().mockResolvedValue({ filename: "sites-81.geojson" });

    const missingProvince = await executeExportDownload({
      kind: "sites-geojson",
      filters: { province: "", from: "", to: "" },
      token: null,
      sessionEpoch: 0,
      onRequireSignIn: vi.fn(),
      onUnauthorized: vi.fn(),
      clients: {
        downloadSitesCsv: vi.fn(),
        downloadSurveysCsv: vi.fn(),
        downloadSitesGeoJson,
      },
    });

    expect(downloadSitesGeoJson).not.toHaveBeenCalled();
    expect(missingProvince).toMatchObject({
      status: "error",
      kind: "sites-geojson",
      message: expect.stringMatching(/province/i),
    });

    const success = await executeExportDownload({
      kind: "sites-geojson",
      filters: { province: "81", from: "2026-01-01", to: "2026-03-31" },
      token: null,
      sessionEpoch: 0,
      onRequireSignIn: vi.fn(),
      onUnauthorized: vi.fn(),
      clients: {
        downloadSitesCsv: vi.fn(),
        downloadSurveysCsv: vi.fn(),
        downloadSitesGeoJson,
      },
    });

    expect(downloadSitesGeoJson).toHaveBeenCalledWith({
      province: "81",
      signal: undefined,
    });
    expect(success).toEqual({
      status: "success",
      kind: "sites-geojson" satisfies ExportKind,
      filename: "sites-81.geojson",
      message: "Downloaded sites-81.geojson.",
    });
  });
});

describe("ExportActions component states", () => {
  it("renders all three export options, active filter scope, explicit caps, and disabled GeoJSON guidance under All Provinces", () => {
    const html = renderToStaticMarkup(
      createElement(ExportActions, {
        province: "",
        provinceLabel: "All Provinces",
        from: "",
        to: "",
      }),
    );

    expect(html).toContain("Sites CSV");
    expect(html).toContain("Surveys CSV");
    expect(html).toContain("Sites GeoJSON");
    expect(html).toContain("10,000 rows");
    expect(html).toContain("2,000 Sites");
    expect(html).toContain("All Provinces");
    expect(html).toContain("All dates");
    expect(html).toMatch(/requires sign-in/i);
    expect(html).toMatch(/<button[^>]*data-export-kind="sites-geojson"[^>]*\sdisabled(?:=""|=|\s|>)/);
    expect(html).toContain("Select a Province filter to export Sites GeoJSON");
  });

  it("enables Sites GeoJSON when a Province is selected and displays date scope and authenticated role", () => {
    const publicProvinceHtml = renderToStaticMarkup(
      createElement(ExportActions, {
        province: "81",
        provinceLabel: "81 — กระบี่",
        from: "2026-01-01",
        to: "2026-03-31",
      }),
    );

    expect(publicProvinceHtml).toContain("81 — กระบี่");
    expect(publicProvinceHtml).toContain("2026-01-01 to 2026-03-31");
    const geoJsonButton =
      publicProvinceHtml.match(/<button[^>]*data-export-kind="sites-geojson"[^>]*>/)?.[0] ?? "";
    expect(geoJsonButton).not.toMatch(/\sdisabled(?:=""|=|>|\s)/);

    const signedInHtml = renderToStaticMarkup(
      createElement(ExportActionsView, {
        province: "81",
        provinceLabel: "81 — กระบี่",
        from: "2026-01-01",
        to: "2026-03-31",
        provinceValid: true,
        dateRangeValid: true,
        isAuthenticated: true,
        userRole: "viewer",
        activeExport: null,
        feedback: null,
        onExport: () => {},
      }),
    );

    expect(signedInHtml).toContain("Protected (viewer)");
    expect(signedInHtml).toContain("10,000 rows");
  });

  it("disables duplicate triggers while pending without fabricated progress percentage and renders error alerts", () => {
    const pendingHtml = renderToStaticMarkup(
      createElement(ExportActionsView, {
        province: "81",
        provinceLabel: "81 — กระบี่",
        from: "2026-01-01",
        to: "2026-03-31",
        provinceValid: true,
        dateRangeValid: true,
        isAuthenticated: true,
        userRole: "viewer",
        activeExport: "surveys-csv",
        feedback: null,
        onExport: () => {},
      }),
    );

    expect(pendingHtml).toMatch(/<button[^>]*data-export-kind="sites-csv"[^>]*\sdisabled(?:=""|=|\s|>)/);
    expect(pendingHtml).toMatch(/<button[^>]*data-export-kind="surveys-csv"[^>]*\sdisabled(?:=""|=|\s|>)/);
    expect(pendingHtml).toMatch(/<button[^>]*data-export-kind="sites-geojson"[^>]*\sdisabled(?:=""|=|\s|>)/);
    expect(pendingHtml).toContain('aria-busy="true"');
    expect(pendingHtml).toContain('role="status"');
    expect(pendingHtml).toContain("Downloading");
    expect(pendingHtml).not.toContain("<progress");
    expect(pendingHtml).not.toMatch(/\d+%/);

    const errorHtml = renderToStaticMarkup(
      createElement(ExportActionsView, {
        province: "81",
        provinceLabel: "81 — กระบี่",
        from: "",
        to: "",
        provinceValid: true,
        dateRangeValid: true,
        isAuthenticated: false,
        userRole: null,
        activeExport: null,
        feedback: {
          tone: "error",
          message:
            "Export exceeds the 10,000 rows limit. Narrow your Province or date filter and try again.",
        },
        onExport: () => {},
      }),
    );

    expect(errorHtml).toContain('role="alert"');
    expect(errorHtml).toContain("10,000 rows");
    expect(errorHtml).toContain("Narrow your Province or date filter");

    const invalidDateHtml = renderToStaticMarkup(
      createElement(ExportActionsView, {
        province: "81",
        provinceLabel: "81 — กระบี่",
        from: "2026-05-01",
        to: "",
        provinceValid: true,
        dateRangeValid: false,
        isAuthenticated: true,
        userRole: "viewer",
        activeExport: null,
        feedback: null,
        onExport: () => {},
      }),
    );
    expect(invalidDateHtml).toContain("Invalid date range");
    expect(invalidDateHtml).toMatch(
      /<button[^>]*data-export-kind="surveys-csv"[^>]*\sdisabled(?:=""|=|\s|>)/,
    );
    const sitesCsvButton =
      invalidDateHtml.match(/<button[^>]*data-export-kind="sites-csv"[^>]*>/)?.[0] ?? "";
    expect(sitesCsvButton).not.toMatch(/\sdisabled(?:=""|=|\s|>)/);
  });
});
