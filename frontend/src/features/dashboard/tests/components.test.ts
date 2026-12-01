import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DashboardSummary } from "../components/DashboardSummary";
import { ProvinceStats } from "../components/ProvinceStats";
import { SiteStatusChart } from "../components/SiteStatusChart";
import { buildTrendSegments, SurveyTrendChart } from "../components/SurveyTrendChart";

describe("DashboardSummary", () => {
  it("renders current Site metrics with Sum of Site areas separately from date-scoped Survey metrics", () => {
    const html = renderToStaticMarkup(
      createElement(DashboardSummary, {
        status: "ready",
        data: {
          activeSites: 120,
          totalAreaRai: 3500.25,
          surveyCount: 510,
          surveyPeriod: { from: "2025-12-01", to: "2026-11-30" },
        },
        error: null,
        onRetry: () => {},
      }),
    );

    expect(html).toContain("120");
    expect(html).toContain("3,500.25 rai");
    expect(html).toContain("Sum of Site areas");
    expect(html).toContain("510");
    expect(html).toContain("2025-12-01");
    expect(html).toContain("2026-11-30");
    expect(html).toMatch(/current/i);
    expect(html).toMatch(/date-filtered|survey period/i);
  });

  it("renders loading and error retry states", () => {
    const loadingHtml = renderToStaticMarkup(
      createElement(DashboardSummary, {
        status: "loading",
        data: null,
        error: null,
        onRetry: () => {},
      }),
    );
    expect(loadingHtml).toContain('role="status"');

    const errorHtml = renderToStaticMarkup(
      createElement(DashboardSummary, {
        status: "error",
        data: null,
        error: "Summary service unavailable",
        onRetry: () => {},
      }),
    );
    expect(errorHtml).toContain('role="alert"');
    expect(errorHtml).toContain("Summary service unavailable");
    expect(errorHtml).toContain("Retry");
  });
});

describe("SiteStatusChart", () => {
  it("renders all five canonical Site statuses in an accessible SVG and table/list", () => {
    const html = renderToStaticMarkup(
      createElement(SiteStatusChart, {
        status: "ready",
        data: {
          statuses: [
            { status: "very_good", count: 10 },
            { status: "good", count: 20 },
            { status: "fair", count: 30 },
            { status: "poor", count: 15 },
            { status: "no_data", count: 45 },
          ],
        },
        error: null,
        onRetry: () => {},
      }),
    );

    expect(html).toContain("<svg");
    expect(html).toContain('role="img"');
    expect(html).toContain("Current Site status");
    expect(html).toContain("Very good");
    expect(html).toContain("Good");
    expect(html).toContain("Fair");
    expect(html).toContain("Poor");
    expect(html).toContain("No data");
    expect(html).toContain("120");
  });

  it("renders empty state when there are zero active Sites", () => {
    const html = renderToStaticMarkup(
      createElement(SiteStatusChart, {
        status: "ready",
        data: {
          statuses: [
            { status: "very_good", count: 0 },
            { status: "good", count: 0 },
            { status: "fair", count: 0 },
            { status: "poor", count: 0 },
            { status: "no_data", count: 0 },
          ],
        },
        error: null,
        onRetry: () => {},
      }),
    );

    expect(html).toContain("No active Sites match");
  });
});

describe("ProvinceStats", () => {
  it("renders Thai Province names, 0-Site Provinces, and Sum of Site areas", () => {
    const html = renderToStaticMarkup(
      createElement(ProvinceStats, {
        status: "ready",
        data: {
          provinces: [
            { code: "81", nameTh: "กระบี่", activeSites: 10, totalAreaRai: 412.5 },
            { code: "92", nameTh: "ตรัง", activeSites: 0, totalAreaRai: 0 },
          ],
        },
        error: null,
        onRetry: () => {},
      }),
    );

    expect(html).toContain("<table");
    expect(html).toContain("กระบี่");
    expect(html).toContain("ตรัง");
    expect(html).toContain("412.50");
    expect(html).toContain("0.00");
    expect(html).toContain("Sum of Site areas (rai)");
  });

  it("renders empty and error retry states", () => {
    const emptyHtml = renderToStaticMarkup(
      createElement(ProvinceStats, {
        status: "ready",
        data: { provinces: [] },
        error: null,
        onRetry: () => {},
      }),
    );
    expect(emptyHtml).toContain("No provinces match");

    const errorHtml = renderToStaticMarkup(
      createElement(ProvinceStats, {
        status: "error",
        data: null,
        error: "Failed to load provinces",
        onRetry: () => {},
      }),
    );
    expect(errorHtml).toContain('role="alert"');
    expect(errorHtml).toContain("Retry");
  });
});

describe("SurveyTrendChart", () => {
  it("breaks trend line segments across null months instead of interpolating", () => {
    const segments = buildTrendSegments([
      { month: "2026-01", averageCoverPercent: 40, surveyCount: 2 },
      { month: "2026-02", averageCoverPercent: 50, surveyCount: 3 },
      { month: "2026-03", averageCoverPercent: null, surveyCount: 0 },
      { month: "2026-04", averageCoverPercent: 70, surveyCount: 1 },
      { month: "2026-05", averageCoverPercent: 80, surveyCount: 4 },
    ]);

    expect(segments).toHaveLength(2);
    expect(segments[0]!.map((point) => point.month)).toEqual(["2026-01", "2026-02"]);
    expect(segments[1]!.map((point) => point.month)).toEqual(["2026-04", "2026-05"]);
  });

  it("renders Monthly cover trend with separate SVG paths for null gaps, sample counts, and accessible table", () => {
    const html = renderToStaticMarkup(
      createElement(SurveyTrendChart, {
        status: "ready",
        data: {
          surveyPeriod: { from: "2026-01-01", to: "2026-05-31" },
          months: [
            { month: "2026-01", averageCoverPercent: 40, surveyCount: 2 },
            { month: "2026-02", averageCoverPercent: 50, surveyCount: 3 },
            { month: "2026-03", averageCoverPercent: null, surveyCount: 0 },
            { month: "2026-04", averageCoverPercent: 70, surveyCount: 1 },
            { month: "2026-05", averageCoverPercent: 80, surveyCount: 4 },
          ],
        },
        error: null,
        onRetry: () => {},
      }),
    );

    expect(html).toContain("Monthly cover trend");
    expect(html).toContain("Mean Survey cover per calendar month");
    expect(html).toContain("2026-01-01");
    expect(html).toContain("2026-05-31");
    expect(html).toContain("10 surveys");
    expect(html).toContain("<svg");
    expect((html.match(/data-trend-segment="true"/g) ?? []).length).toBe(2);
    expect((html.match(/data-trend-point="true"/g) ?? []).length).toBe(4);
    expect(html).toContain("No surveys");
  });

  it("renders empty state when all months have zero surveys", () => {
    const html = renderToStaticMarkup(
      createElement(SurveyTrendChart, {
        status: "ready",
        data: {
          surveyPeriod: { from: "2026-01-01", to: "2026-02-28" },
          months: [
            { month: "2026-01", averageCoverPercent: null, surveyCount: 0 },
            { month: "2026-02", averageCoverPercent: null, surveyCount: 0 },
          ],
        },
        error: null,
        onRetry: () => {},
      }),
    );

    expect(html).toContain("No surveys recorded");
  });
});
