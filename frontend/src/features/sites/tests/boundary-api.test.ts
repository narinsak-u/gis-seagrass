import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiClientError, apiClient } from "@/src/lib/api";
import type { SiteGeometry } from "../types";
import { updateSiteGeometry } from "../api";

const geometry: Extract<SiteGeometry, { type: "Polygon" }> = {
  type: "Polygon",
  coordinates: [[[99, 7], [100, 7], [100, 8], [99, 8], [99, 7]]],
};

const savedSite = {
  type: "Feature" as const,
  geometry,
  properties: { code: "TRG-001", name: "Trung meadow", province_code: "92", area_rai: 120, version: 2 },
};

afterEach(() => vi.restoreAllMocks());

describe("Site boundary update API", () => {
  it("patches WGS84 geometry with the fresh version and explicit session token", async () => {
    const request = vi.spyOn(apiClient, "request").mockResolvedValue({ status: 200, data: savedSite } as never);

    await expect(updateSiteGeometry({
      code: "TRG-001",
      geometry,
      version: 1,
      token: "current-session-token",
    })).resolves.toEqual(savedSite);

    expect(request).toHaveBeenCalledWith(expect.objectContaining({
      url: "/sites/TRG-001",
      method: "PATCH",
      data: { geometry, version: 1 },
      headers: { Authorization: "Bearer current-session-token" },
    }));
  });

  it.each(["VERSION_CONFLICT", "INVALID_GEOMETRY", "OUTSIDE_COVERAGE", "SURVEYS_OUTSIDE"])(
    "preserves the %s rejection without retrying",
    async (code) => {
      const request = vi.spyOn(apiClient, "request").mockRejectedValue({
        isAxiosError: true,
        response: {
          status: code === "VERSION_CONFLICT" ? 409 : 400,
          data: { error: { code, message: "Boundary was rejected" } },
        },
      });

      await expect(updateSiteGeometry({
        code: "TRG-001",
        geometry,
        version: 1,
        token: "current-session-token",
      })).rejects.toMatchObject({ code, message: "Boundary was rejected" } satisfies Partial<ApiClientError>);
      expect(request).toHaveBeenCalledTimes(1);
    },
  );

  it("rejects invalid coordinates before sending a request", async () => {
    const request = vi.spyOn(apiClient, "request");
    await expect(updateSiteGeometry({
      code: "TRG-001",
      geometry: { type: "Polygon", coordinates: [[[99, 7], [100], [100, 8], [99, 7]]] } as never,
      version: 1,
      token: "current-session-token",
    })).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
  });
});
