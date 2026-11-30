import { describe, expect, it } from "vitest";
import {
  buildDashboardSearchParams,
  parseDashboardFilters,
  validateDashboardFilters,
} from "../filters";
import {
  dashboardProvincesQueryOptions,
  dashboardQueryKeys,
  dashboardSiteStatusQueryOptions,
  dashboardSummaryQueryOptions,
  dashboardSurveyTrendsQueryOptions,
} from "../hooks/dashboard-query";

describe("Dashboard filter parsing and validation", () => {
  it("accepts empty filters as valid defaults", () => {
    const parsed = parseDashboardFilters(new URLSearchParams());
    expect(parsed).toEqual({
      filters: { province: "", from: "", to: "" },
      provinceValid: true,
      dateRangeValid: true,
      provinceError: null,
      dateError: null,
    });
  });

  it("accepts valid 2-digit province and inclusive date range up to 120 calendar months", () => {
    const parsed = parseDashboardFilters(
      new URLSearchParams("province=81&from=2016-02-01&to=2026-01-31"),
    );
    expect(parsed).toEqual({
      filters: { province: "81", from: "2016-02-01", to: "2026-01-31" },
      provinceValid: true,
      dateRangeValid: true,
      provinceError: null,
      dateError: null,
    });
  });

  it("rejects malformed province codes", () => {
    for (const bad of ["8", "811", "AB"]) {
      const result = validateDashboardFilters({ province: bad, from: "", to: "" });
      expect(result.provinceValid).toBe(false);
      expect(result.provinceError).toMatch(/2-digit/i);
      expect(result.dateRangeValid).toBe(true);
    }
  });

  it("rejects half-specified date ranges", () => {
    const onlyFrom = validateDashboardFilters({ province: "", from: "2026-01-01", to: "" });
    expect(onlyFrom.dateRangeValid).toBe(false);
    expect(onlyFrom.dateError).toMatch(/both/i);

    const onlyTo = validateDashboardFilters({ province: "", from: "", to: "2026-01-31" });
    expect(onlyTo.dateRangeValid).toBe(false);
    expect(onlyTo.dateError).toMatch(/both/i);
  });

  it("rejects invalid calendar dates, inverted ranges, and spans exceeding 120 months", () => {
    const invalidCalendar = validateDashboardFilters({
      province: "",
      from: "2026-02-30",
      to: "2026-03-01",
    });
    expect(invalidCalendar.dateRangeValid).toBe(false);
    expect(invalidCalendar.dateError).toMatch(/YYYY-MM-DD/i);

    const inverted = validateDashboardFilters({
      province: "",
      from: "2026-05-01",
      to: "2026-04-30",
    });
    expect(inverted.dateRangeValid).toBe(false);
    expect(inverted.dateError).toMatch(/on or before/i);

    const overCap = validateDashboardFilters({
      province: "",
      from: "2016-01-01",
      to: "2026-01-31",
    });
    expect(overCap.dateRangeValid).toBe(false);
    expect(overCap.dateError).toMatch(/120/);
  });

  it("builds URLSearchParams omitting empty values", () => {
    expect(buildDashboardSearchParams({ province: "", from: "", to: "" }).toString()).toBe("");
    expect(
      buildDashboardSearchParams({
        province: " 92 ",
        from: "2025-12-01",
        to: "2026-11-30",
      }).toString(),
    ).toBe("province=92&from=2025-12-01&to=2026-11-30");
  });
});

describe("Dashboard query keys and options", () => {
  it("groups all query keys under ['dashboard'] and distinguishes unfiltered vs filtered provinces", () => {
    expect(dashboardQueryKeys.all).toEqual(["dashboard"]);
    expect(dashboardQueryKeys.provinces()[0]).toBe("dashboard");
    expect(dashboardQueryKeys.provinces()).not.toEqual(dashboardQueryKeys.provinces("81"));
    expect(dashboardQueryKeys.summary({ province: "81", from: "2026-01-01", to: "2026-03-31" })[0]).toBe("dashboard");
    expect(dashboardQueryKeys.siteStatus("81")[0]).toBe("dashboard");
    expect(dashboardQueryKeys.surveyTrends({ province: "81" })[0]).toBe("dashboard");
  });

  it("disables invalid filtered queries while keeping query keys stable", () => {
    const summaryDisabled = dashboardSummaryQueryOptions({
      province: "81",
      from: "2026-05-01",
      to: "2026-04-01",
      enabled: false,
    });
    expect(summaryDisabled.enabled).toBe(false);

    const statusOptions = dashboardSiteStatusQueryOptions({ province: "81", enabled: true });
    expect(statusOptions.enabled).toBe(true);

    const provincesOptions = dashboardProvincesQueryOptions({ enabled: true });
    expect(provincesOptions.queryKey).toEqual(dashboardQueryKeys.provinces(undefined));

    const trendsDisabled = dashboardSurveyTrendsQueryOptions({
      province: "81",
      enabled: false,
    });
    expect(trendsDisabled.enabled).toBe(false);
  });
});
