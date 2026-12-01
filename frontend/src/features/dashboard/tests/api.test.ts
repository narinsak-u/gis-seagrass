import { afterEach, describe, expect, it, vi } from "vitest";
import { apiClient } from "@/src/lib/api";
import {
  fetchDashboardProvinces,
  fetchDashboardSiteStatus,
  fetchDashboardSummary,
  fetchDashboardSurveyTrends,
} from "../api";

afterEach(() => vi.restoreAllMocks());

describe("Dashboard API client", () => {
  it("fetches and validates dashboard summary with optional province and date filters", async () => {
    const controller = new AbortController();
    const request = vi.spyOn(apiClient, "request").mockResolvedValue({
      status: 200,
      data: {
        activeSites: 12,
        totalAreaRai: 345.67,
        surveyCount: 48,
        surveyPeriod: { from: "2025-12-01", to: "2026-11-30" },
      },
    } as never);

    const summary = await fetchDashboardSummary({
      province: "81",
      from: "2025-12-01",
      to: "2026-11-30",
      signal: controller.signal,
    });

    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        url: "/dashboard/summary",
        params: { province: "81", from: "2025-12-01", to: "2026-11-30" },
        signal: controller.signal,
        headers: undefined,
      }),
    );
    expect(summary).toEqual({
      activeSites: 12,
      totalAreaRai: 345.67,
      surveyCount: 48,
      surveyPeriod: { from: "2025-12-01", to: "2026-11-30" },
    });
  });

  it("omits empty filter params when calling dashboard summary", async () => {
    const request = vi.spyOn(apiClient, "request").mockResolvedValue({
      status: 200,
      data: {
        activeSites: 0,
        totalAreaRai: 0,
        surveyCount: 0,
        surveyPeriod: { from: "2025-12-01", to: "2026-11-30" },
      },
    } as never);

    await fetchDashboardSummary({});

    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        url: "/dashboard/summary",
        params: {},
      }),
    );
  });

  it("fetches and validates site status distribution", async () => {
    const request = vi.spyOn(apiClient, "request").mockResolvedValue({
      status: 200,
      data: {
        statuses: [
          { status: "very_good", count: 2 },
          { status: "good", count: 3 },
          { status: "fair", count: 1 },
          { status: "poor", count: 0 },
          { status: "no_data", count: 4 },
        ],
      },
    } as never);

    const result = await fetchDashboardSiteStatus({ province: "92" });

    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        url: "/dashboard/site-status",
        params: { province: "92" },
      }),
    );
    expect(result.statuses).toHaveLength(5);
  });

  it("fetches and validates province breakdown including 0-Site provinces", async () => {
    const request = vi.spyOn(apiClient, "request").mockResolvedValue({
      status: 200,
      data: {
        provinces: [
          { code: "81", nameTh: "กระบี่", activeSites: 5, totalAreaRai: 120.5 },
          { code: "92", nameTh: "ตรัง", activeSites: 0, totalAreaRai: 0 },
        ],
      },
    } as never);

    const result = await fetchDashboardProvinces({});

    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        url: "/dashboard/provinces",
        params: {},
      }),
    );
    expect(result.provinces).toEqual([
      { code: "81", nameTh: "กระบี่", activeSites: 5, totalAreaRai: 120.5 },
      { code: "92", nameTh: "ตรัง", activeSites: 0, totalAreaRai: 0 },
    ]);
  });

  it("fetches and validates survey trends with nullable averageCoverPercent", async () => {
    const request = vi.spyOn(apiClient, "request").mockResolvedValue({
      status: 200,
      data: {
        surveyPeriod: { from: "2026-01-01", to: "2026-03-31" },
        months: [
          { month: "2026-01", averageCoverPercent: 41.25, surveyCount: 6 },
          { month: "2026-02", averageCoverPercent: null, surveyCount: 0 },
          { month: "2026-03", averageCoverPercent: 65, surveyCount: 2 },
        ],
      },
    } as never);

    const result = await fetchDashboardSurveyTrends({
      from: "2026-01-01",
      to: "2026-03-31",
    });

    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        url: "/dashboard/survey-trends",
        params: { from: "2026-01-01", to: "2026-03-31" },
      }),
    );
    expect(result.months[1]).toEqual({
      month: "2026-02",
      averageCoverPercent: null,
      surveyCount: 0,
    });
  });

  it("rejects malformed responses across all four dashboard endpoints with INVALID_API_RESPONSE", async () => {
    vi.spyOn(apiClient, "request").mockResolvedValue({
      status: 200,
      data: { unexpected: true },
    } as never);

    await expect(fetchDashboardSummary({})).rejects.toMatchObject({
      code: "INVALID_API_RESPONSE",
    });
    await expect(fetchDashboardSiteStatus({})).rejects.toMatchObject({
      code: "INVALID_API_RESPONSE",
    });
    await expect(fetchDashboardProvinces({})).rejects.toMatchObject({
      code: "INVALID_API_RESPONSE",
    });
    await expect(fetchDashboardSurveyTrends({})).rejects.toMatchObject({
      code: "INVALID_API_RESPONSE",
    });
  });
});
