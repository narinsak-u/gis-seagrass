import { describe, expect, it } from "vitest";
import { shouldFetchSurveyViewport } from "../viewport-api";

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
