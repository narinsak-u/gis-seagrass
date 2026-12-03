import { describe, expect, it, vi } from "vitest";
import { apiRequest } from "@/src/lib/api";
import {
  fetchSurveyViewport,
  resolveVisibleSurveyPoints,
  shouldFetchSurveyViewport,
} from "../viewport-api";

vi.mock("@/src/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/src/lib/api")>()),
  apiRequest: vi.fn(),
}));
describe("Survey viewport eligibility", () => {
  const eligible = (overrides: Partial<Parameters<typeof shouldFetchSurveyViewport>[0]> = {}) =>
    shouldFetchSurveyViewport({
      enabled: true,
      role: "viewer",
      selectedSiteCode: null,
      zoom: 12,
      ...overrides,
    });

  it("requires zoom 12, authorization, enabled layer, and no selected Site", () => {
    expect(eligible({ zoom: 11.99 })).toBe(false);
    expect(eligible({ zoom: 12 })).toBe(true);
    expect(eligible({ role: null })).toBe(false);
    expect(eligible({ enabled: false })).toBe(false);
    expect(eligible({ selectedSiteCode: "TRG-001" })).toBe(false);
  });
});
describe("Survey viewport response", () => {
  it("rejects malformed successful GeoJSON with INVALID_API_RESPONSE", async () => {
    vi.mocked(apiRequest).mockResolvedValueOnce({ type: "FeatureCollection", features: [{}] });
    await expect(fetchSurveyViewport({ bbox: "1,2,3,4", token: "token" }))
      .rejects.toMatchObject({ code: "INVALID_API_RESPONSE" });
  });
  it("accepts the minimal bounded API response without Survey audit data", async () => {
    const feature = {
      type: "Feature",
      id: "7",
      geometry: { type: "Point", coordinates: [100.15, 10.15] },
      properties: { id: "7" },
    };
    vi.mocked(apiRequest).mockResolvedValueOnce({
      type: "FeatureCollection",
      features: [feature],
      limit: 1000,
    });
    await expect(fetchSurveyViewport({ bbox: "100,10,101,11", token: "token" }))
      .resolves.toStrictEqual({ type: "FeatureCollection", features: [feature] });
  });
});

describe("Visible Survey points resolution", () => {
  const selectedPoints = {
    type: "FeatureCollection" as const,
    features: [{
      type: "Feature" as const,
      id: "1",
      geometry: { type: "Point" as const, coordinates: [100.15, 10.15] as [number, number] },
      properties: { id: "1", siteCode: "TRG-001" },
    }],
  };
  const viewportPoints = {
    type: "FeatureCollection" as const,
    features: [{
      type: "Feature" as const,
      id: "2",
      geometry: { type: "Point" as const, coordinates: [100.16, 10.16] as [number, number] },
      properties: { id: "2" },
    }],
  };

  it("returns null on unauthorized state or viewport query error and prioritizes selected Site", () => {
    expect(resolveVisibleSurveyPoints({
      authorized: false,
      selectedSiteCode: "TRG-001",
      selectedSitePoints: selectedPoints,
      viewportEligible: true,
      viewportPoints,
      viewportIsError: false,
    })).toBeNull();
    expect(resolveVisibleSurveyPoints({
      authorized: true,
      selectedSiteCode: "TRG-001",
      selectedSitePoints: selectedPoints,
      viewportEligible: true,
      viewportPoints,
      viewportIsError: false,
    })).toStrictEqual(selectedPoints);
    expect(resolveVisibleSurveyPoints({
      authorized: true,
      selectedSiteCode: null,
      selectedSitePoints: null,
      viewportEligible: true,
      viewportPoints,
      viewportIsError: true,
    })).toBeNull();
    expect(resolveVisibleSurveyPoints({
      authorized: true,
      selectedSiteCode: null,
      selectedSitePoints: null,
      viewportEligible: true,
      viewportPoints,
      viewportIsError: false,
    })).toStrictEqual(viewportPoints);
  });
});
