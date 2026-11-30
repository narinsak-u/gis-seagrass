import { QueryClient } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiClientError, apiClient } from "@/src/lib/api";
import { renameSite } from "../api";
import { invalidateSiteQueries, siteQueryKeys } from "../hooks/site-detail-query";
import { siteNameSchema, siteWriteResponseSchema } from "../schema";

const savedSite = {
  type: "Feature" as const,
  geometry: {
    type: "MultiPolygon" as const,
    coordinates: [[[[99, 7], [100, 7], [100, 8], [99, 8], [99, 7]]]],
  },
  properties: {
    code: "TRG-001",
    name: "Renamed meadow",
    province_code: "92",
    area_rai: 120,
    version: 2,
  },
};

afterEach(() => vi.restoreAllMocks());

describe("Site rename API", () => {
  it("sends the fresh version, validated name, and explicit in-memory token", async () => {
    const controller = new AbortController();
    const request = vi.spyOn(apiClient, "request").mockResolvedValue({
      status: 200,
      data: savedSite,
    } as never);

    const result = await renameSite({
      code: "TRG-001",
      name: "Renamed meadow",
      version: 1,
      token: "current-session-token",
      signal: controller.signal,
    });

    expect(request).toHaveBeenCalledWith(expect.objectContaining({
      url: "/sites/TRG-001",
      method: "PATCH",
      data: { name: "Renamed meadow", version: 1 },
      signal: controller.signal,
      headers: { Authorization: "Bearer current-session-token" },
    }));
    expect(result).toEqual(savedSite);
  });

  it("rejects malformed write responses while accepting derived fields as absent", async () => {
    vi.spyOn(apiClient, "request").mockResolvedValue({
      status: 200,
      data: { ...savedSite, properties: { ...savedSite.properties, version: undefined } },
    } as never);

    await expect(renameSite({
      code: "TRG-001", name: "Renamed meadow", version: 1, token: "token",
    })).rejects.toMatchObject({ code: "INVALID_API_RESPONSE" });
    expect(siteWriteResponseSchema.safeParse(savedSite).success).toBe(true);
  });

  it("validates and trims the name before sending a request", async () => {
    const request = vi.spyOn(apiClient, "request");
    expect(siteNameSchema.parse("  South meadow  ")).toBe("South meadow");
    expect(siteNameSchema.safeParse("  \n ").success).toBe(false);

    await expect(renameSite({
      code: "TRG-001", name: "  \n ", version: 1, token: "token",
    })).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
  });

  it.each([
    [401, "UNAUTHORIZED"],
    [403, "FORBIDDEN"],
    [409, "VERSION_CONFLICT"],
  ])("preserves HTTP %i errors for the editor", async (status, code) => {
    vi.spyOn(apiClient, "request").mockRejectedValue({
      isAxiosError: true,
      response: {
        status,
        data: { error: { code, message: "Site could not be saved", details: { current: savedSite } } },
      },
    });

    await expect(renameSite({
      code: "TRG-001", name: "Renamed meadow", version: 1, token: "token",
    })).rejects.toMatchObject({
      status,
      code,
      details: { current: savedSite },
    } satisfies Partial<ApiClientError>);
  });
});

describe("Site rename cache refresh", () => {
  it("invalidates the selected detail and every active viewport result", async () => {
    const client = new QueryClient();
    client.setQueryData(siteQueryKeys.detail("TRG-001"), { properties: { name: "Old" } });
    client.setQueryData(["sites", "viewport", "99,6,100,8", undefined, "active"], []);
    client.setQueryData(siteQueryKeys.detail("PAN-001"), { properties: { name: "Other" } });

    await invalidateSiteQueries(client, "TRG-001");

    expect(client.getQueryState(siteQueryKeys.detail("TRG-001"))?.isInvalidated).toBe(true);
    expect(client.getQueryState(["sites", "viewport", "99,6,100,8", undefined, "active"])?.isInvalidated).toBe(true);
    expect(client.getQueryState(siteQueryKeys.detail("PAN-001"))?.isInvalidated).toBe(false);
    client.clear();
  });
});
