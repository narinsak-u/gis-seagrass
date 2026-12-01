import { QueryClient } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiClientError, apiClient } from "@/src/lib/api";
import { createSite, renameSite } from "../api";
import { parseSiteGeometryCoordinates } from "../site-creation";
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

describe("Site creation API", () => {
  it("posts only the code, name, and WGS84 Polygon with the explicit token", async () => {
    const geometry = {
      type: "Polygon" as const,
      coordinates: [[[99, 7], [100, 7], [100, 8], [99, 8], [99, 7]]] as [number, number][][],
    };
    const request = vi.spyOn(apiClient, "request").mockResolvedValue({
      status: 201,
      data: {
        ...savedSite,
        geometry,
        properties: { ...savedSite.properties, code: "NEW-01", name: "New meadow" },
      },
    } as never);

    const result = await createSite({
      code: "NEW-01",
      name: " New meadow ",
      geometry,
      token: "current-session-token",
    });

    expect(request).toHaveBeenCalledWith(expect.objectContaining({
      url: "/sites",
      method: "POST",
      data: {
        type: "Feature",
        geometry,
        properties: { code: "NEW-01", name: "New meadow" },
      },
      headers: { Authorization: "Bearer current-session-token" },
    }));
    expect(result.properties.code).toBe("NEW-01");
    expect(result.properties.area_rai).toBe(120);
  });
  it("posts a WGS84 MultiPolygon and accepts the normalized MultiPolygon response", async () => {
    const geometry = {
      type: "MultiPolygon" as const,
      coordinates: [
        [[[99, 7], [99.01, 7], [99.01, 7.01], [99, 7.01], [99, 7]]],
        [[[100, 8], [100.01, 8], [100.01, 8.01], [100, 8.01], [100, 8]]],
      ] as [number, number][][][],
    };
    const request = vi.spyOn(apiClient, "request").mockResolvedValue({
      status: 201,
      data: {
        ...savedSite,
        geometry,
        properties: { ...savedSite.properties, code: "MULTI-01", name: "Two areas" },
      },
    } as never);

    const result = await createSite({
      code: "MULTI-01",
      name: "Two areas",
      geometry,
      token: "current-session-token",
    });

    expect(request).toHaveBeenCalledWith(expect.objectContaining({
      method: "POST",
      data: { type: "Feature", geometry, properties: { code: "MULTI-01", name: "Two areas" } },
    }));
    expect(result.geometry).toEqual(geometry);
  });

  it("preserves every coordinate-entered disjoint Polygon part", () => {
    expect(parseSiteGeometryCoordinates("99,7\n100,7\n100,8\n99,8\n99,7\n\n101,7\n102,7\n102,8\n101,8\n101,7")).toEqual({
      type: "MultiPolygon",
      coordinates: [
        [[[99, 7], [100, 7], [100, 8], [99, 8], [99, 7]]],
        [[[101, 7], [102, 7], [102, 8], [101, 8], [101, 7]]],
      ],
    });
  });

  it("preserves server validation errors and rejects malformed responses", async () => {
    const geometry = {
      type: "Polygon" as const,
      coordinates: [[[99, 7], [100, 7], [100, 8], [99, 8], [99, 7]]] as [number, number][][],
    };
    vi.spyOn(apiClient, "request").mockRejectedValue({
      isAxiosError: true,
      response: {
        status: 409,
        data: { error: { code: "DUPLICATE_CODE", message: "Code is reserved", details: {} } },
      },
    });
    await expect(createSite({
      code: "NEW-01", name: "New meadow", geometry, token: "token",
    })).rejects.toMatchObject({ status: 409, code: "DUPLICATE_CODE", message: "Code is reserved" });

    vi.mocked(apiClient.request).mockResolvedValue({
      status: 201,
      data: { ...savedSite, properties: { ...savedSite.properties, code: "WRONG" } },
    } as never);
    await expect(createSite({
      code: "NEW-01", name: "New meadow", geometry, token: "token",
    })).rejects.toMatchObject({ code: "INVALID_API_RESPONSE" });
  });
});

describe("Polygon coordinate entry", () => {
  it("preserves a single closed ring without silently repairing it", () => {
    expect(parseSiteGeometryCoordinates("99,7\n100,7\n100,8\n99,8\n99,7")).toEqual({
      type: "Polygon",
      coordinates: [[[99, 7], [100, 7], [100, 8], [99, 8], [99, 7]]],
    });
  });

  it("rejects malformed, out-of-range, and unclosed coordinates", () => {
    expect(() => parseSiteGeometryCoordinates("99,7\nnope\n100,8")).toThrow();
    expect(() => parseSiteGeometryCoordinates("181,7\n100,7\n100,8\n181,7")).toThrow();
    expect(() => parseSiteGeometryCoordinates("99,7\n100,7\n100,8\n99,8")).toThrow(/Close each polygon ring/);
  });
});

describe("Site rename cache refresh", () => {
  it("invalidates the selected detail, active viewport, and dashboard queries", async () => {
    const client = new QueryClient();
    client.setQueryData(siteQueryKeys.detail("TRG-001"), { properties: { name: "Old" } });
    client.setQueryData(["sites", "viewport", "99,6,100,8", undefined, "active"], []);
    client.setQueryData(["dashboard", "summary", "all", "default", "default"], { activeSites: 1 });
    client.setQueryData(siteQueryKeys.detail("PAN-001"), { properties: { name: "Other" } });

    await invalidateSiteQueries(client, "TRG-001");

    expect(client.getQueryState(siteQueryKeys.detail("TRG-001"))?.isInvalidated).toBe(true);
    expect(client.getQueryState(["sites", "viewport", "99,6,100,8", undefined, "active"])?.isInvalidated).toBe(true);
    expect(client.getQueryState(["dashboard", "summary", "all", "default", "default"])?.isInvalidated).toBe(true);
    expect(client.getQueryState(siteQueryKeys.detail("PAN-001"))?.isInvalidated).toBe(false);
    client.clear();
  });
});
