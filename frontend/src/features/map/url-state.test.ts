import { describe, expect, it } from "vitest";
import { EMPTY_SITE_FILTERS } from "@/src/features/sites/filtering";
import { parseWorkspaceUrl, serializeWorkspaceUrl } from "./url-state";

describe("workspace URL state", () => {
  it("restores only valid, bounded public parameters", () => {
    expect(parseWorkspaceUrl("https://example.test/map?site=TRG-001&province=92&status=poor&q=sea%20grass&token=secret")).toEqual({
      site: "TRG-001",
      filters: { province: "92", siteStatus: "poor", search: "sea grass" },
    });
    expect(parseWorkspaceUrl("https://example.test/map?site=%3Cscript%3E&province=999&status=admin&q=" + "x".repeat(101))).toEqual({
      site: null,
      filters: EMPTY_SITE_FILTERS,
    });
  });

  it("serializes a stable canonical URL without unrelated or private parameters", () => {
    expect(serializeWorkspaceUrl("https://example.test/map?token=secret&z=1#map", {
      site: "TRG-001",
      filters: { province: "92", siteStatus: "poor", search: "sea grass" },
    })).toBe("/map?site=TRG-001&province=92&status=poor&q=sea+grass#map");
    expect(serializeWorkspaceUrl("https://example.test/map?site=old", {
      site: null,
      filters: EMPTY_SITE_FILTERS,
    })).toBe("/map");
  });
});
