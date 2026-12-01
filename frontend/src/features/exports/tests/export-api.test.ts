import { AxiosError, type InternalAxiosRequestConfig } from "axios";
import { afterEach, describe, expect, it, vi } from "vitest";
import { apiClient, apiDownloadBlob, ApiClientError } from "@/src/lib/api";
import {
  downloadSitesCsv,
  downloadSitesGeoJson,
  downloadSurveysCsv,
  parseContentDispositionFilename,
  triggerBlobDownload,
} from "../api";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("apiDownloadBlob", () => {
  it("downloads a Blob response with params, signal, and optional Bearer token", async () => {
    const controller = new AbortController();
    const csvBlob = new Blob(["\uFEFFcode,name\r\nS1,Site One\r\n"], {
      type: "text/csv; charset=utf-8",
    });
    const capturedConfigs: InternalAxiosRequestConfig[] = [];
    const previousAdapter = apiClient.defaults.adapter;

    apiClient.defaults.adapter = async (config) => {
      capturedConfigs.push(config);
      return {
        data: csvBlob,
        status: 200,
        statusText: "OK",
        headers: {
          "content-disposition": 'attachment; filename="sites-81.csv"',
          "content-type": "text/csv; charset=utf-8",
        },
        config,
      };
    };

    try {
      const publicResult = await apiDownloadBlob("/exports/sites.csv", {
        params: { province: "81" },
        signal: controller.signal,
        accept: "text/csv, application/json",
      });

      expect(capturedConfigs[0]?.url).toBe("/exports/sites.csv");
      expect(capturedConfigs[0]?.method?.toUpperCase()).toBe("GET");
      expect(capturedConfigs[0]?.responseType).toBe("blob");
      expect(capturedConfigs[0]?.params).toEqual({ province: "81" });
      expect(capturedConfigs[0]?.signal).toBe(controller.signal);
      expect(capturedConfigs[0]?.headers.get("Accept")).toBe("text/csv, application/json");
      expect(capturedConfigs[0]?.headers.get("Authorization")).toBeUndefined();
      expect(publicResult.blob).toBe(csvBlob);
      expect(publicResult.contentDisposition).toBe('attachment; filename="sites-81.csv"');

      await apiDownloadBlob("/exports/surveys.csv", {
        token: "secret-token",
      });
      expect(capturedConfigs[1]?.headers.get("Authorization")).toBe("Bearer secret-token");
    } finally {
      apiClient.defaults.adapter = previousAdapter;
    }
  });

  it.each([
    [400, "VALIDATION_ERROR", "Validation failed", {}],
    [401, "UNAUTHORIZED", "Missing or invalid token", {}],
    [403, "FORBIDDEN", "Insufficient role", {}],
    [413, "EXPORT_LIMIT_EXCEEDED", "Export limit exceeded", { limit: 10000 }],
  ])(
    "parses JSON error Blob responses for HTTP %i (%s) into ApiClientError",
    async (status, code, message, details) => {
      const previousAdapter = apiClient.defaults.adapter;
      const errorBlob = new Blob(
        [JSON.stringify({ error: { code, message, details } })],
        { type: "application/json" },
      );

      apiClient.defaults.adapter = async (config) => {
        throw new AxiosError(`Request failed with status ${status}`, "ERR_BAD_REQUEST", config, undefined, {
          data: errorBlob,
          status,
          statusText: "Error",
          headers: { "content-type": "application/json" },
          config,
        });
      };

      try {
        await expect(apiDownloadBlob("/exports/surveys.csv")).rejects.toMatchObject({
          name: "ApiClientError",
          status,
          code,
          message,
          details,
        } satisfies Partial<ApiClientError>);
      } finally {
        apiClient.defaults.adapter = previousAdapter;
      }
    },
  );

  it("falls back cleanly on non-JSON error blobs, network errors, and aborts", async () => {
    const previousAdapter = apiClient.defaults.adapter;
    apiClient.defaults.adapter = async (config) => {
      throw new AxiosError("Gateway error", "ERR_BAD_RESPONSE", config, undefined, {
        data: new Blob(["<html>502 Bad Gateway</html>"], { type: "text/html" }),
        status: 502,
        statusText: "Bad Gateway",
        headers: {},
        config,
      });
    };

    try {
      await expect(apiDownloadBlob("/exports/sites.csv")).rejects.toMatchObject({
        status: 502,
        code: "HTTP_502",
        details: {},
      });

      apiClient.defaults.adapter = async () => {
        throw new Error("Connection reset");
      };
      await expect(apiDownloadBlob("/exports/sites.csv")).rejects.toMatchObject({
        status: 0,
        code: "NETWORK_ERROR",
      });

      const controller = new AbortController();
      controller.abort();
      await expect(
        apiDownloadBlob("/exports/sites.csv", { signal: controller.signal }),
      ).rejects.toMatchObject({ name: "AbortError" });
    } finally {
      apiClient.defaults.adapter = previousAdapter;
    }
  });
});

describe("parseContentDispositionFilename", () => {
  it("extracts quoted, unquoted, and RFC 5987 filenames safely with fallback", () => {
    expect(
      parseContentDispositionFilename('attachment; filename="sites-81.csv"', "sites.csv"),
    ).toBe("sites-81.csv");
    expect(
      parseContentDispositionFilename("attachment; filename=surveys.csv", "fallback.csv"),
    ).toBe("surveys.csv");
    expect(
      parseContentDispositionFilename(
        "attachment; filename*=UTF-8''sites-81%20export.geojson",
        "sites.geojson",
      ),
    ).toBe("sites-81 export.geojson");

    expect(parseContentDispositionFilename(null, "sites.csv")).toBe("sites.csv");
    expect(parseContentDispositionFilename("attachment; filename=\"\"", "sites.csv")).toBe(
      "sites.csv",
    );
    expect(
      parseContentDispositionFilename('attachment; filename="../../etc/passwd"', "sites.csv"),
    ).toBe("sites.csv");
    expect(
      parseContentDispositionFilename('attachment; filename="bad\\name.csv"', "sites.csv"),
    ).toBe("sites.csv");
  });
});

describe("triggerBlobDownload", () => {
  it("creates a Blob URL, triggers anchor download, and always revokes the Blob URL in finally", () => {
    const createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:mock-1");
    const revokeObjectURL = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const click = vi.fn();
    const remove = vi.fn();
    const appendChild = vi.fn();
    const anchor = {
      href: "",
      download: "",
      style: { display: "" },
      click,
      remove,
    };

    vi.stubGlobal("document", {
      createElement: vi.fn(() => anchor),
      body: { appendChild },
    });

    const blob = new Blob(["test"], { type: "text/csv" });
    triggerBlobDownload(blob, "sites-81.csv");

    expect(createObjectURL).toHaveBeenCalledWith(blob);
    expect(anchor.href).toBe("blob:mock-1");
    expect(anchor.download).toBe("sites-81.csv");
    expect(appendChild).toHaveBeenCalledWith(anchor);
    expect(click).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:mock-1");

    // Verify cleanup still runs when click() throws
    createObjectURL.mockReturnValue("blob:mock-2");
    click.mockImplementationOnce(() => {
      throw new Error("Click blocked");
    });

    expect(() => triggerBlobDownload(blob, "sites.csv")).toThrow("Click blocked");
    expect(remove).toHaveBeenCalledTimes(2);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:mock-2");
  });
});

describe("export download callers", () => {
  function stubDownloadDom() {
    const createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:export-url");
    const revokeObjectURL = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const click = vi.fn();
    const remove = vi.fn();
    const anchor = {
      href: "",
      download: "",
      style: { display: "" },
      click,
      remove,
    };
    vi.stubGlobal("document", {
      createElement: vi.fn(() => anchor),
      body: { appendChild: vi.fn() },
    });
    return { createObjectURL, revokeObjectURL, anchor, click };
  }

  it("downloads Sites CSV publicly with optional province and fallback filename", async () => {
    const { anchor, revokeObjectURL } = stubDownloadDom();
    const request = vi.spyOn(apiClient, "request").mockResolvedValue({
      status: 200,
      data: new Blob(["\uFEFFcode\r\n"], { type: "text/csv" }),
      headers: {},
    } as never);

    const result = await downloadSitesCsv({ province: " 81 " });

    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        url: "/exports/sites.csv",
        params: { province: "81" },
        responseType: "blob",
      }),
    );
    expect(request.mock.calls[0]?.[0]?.headers?.Authorization).toBeUndefined();
    expect(anchor.download).toBe("sites-81.csv");
    expect(result.filename).toBe("sites-81.csv");
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:export-url");
  });

  it("downloads Surveys CSV with explicit Bearer token, province, and date filters", async () => {
    const { anchor, revokeObjectURL } = stubDownloadDom();
    const request = vi.spyOn(apiClient, "request").mockResolvedValue({
      status: 200,
      data: new Blob(["\uFEFFsite_code\r\n"], { type: "text/csv" }),
      headers: { "content-disposition": 'attachment; filename="surveys-92.csv"' },
    } as never);

    const result = await downloadSurveysCsv({
      province: "92",
      from: "2026-01-01",
      to: "2026-03-31",
      token: "viewer-token",
    });

    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        url: "/exports/surveys.csv",
        params: { province: "92", from: "2026-01-01", to: "2026-03-31" },
        responseType: "blob",
        headers: expect.objectContaining({ Authorization: "Bearer viewer-token" }),
      }),
    );
    expect(anchor.download).toBe("surveys-92.csv");
    expect(result.filename).toBe("surveys-92.csv");
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:export-url");
  });

  it("downloads Sites GeoJSON publicly with province/bbox scope and fallback filename", async () => {
    const { anchor, revokeObjectURL } = stubDownloadDom();
    const request = vi.spyOn(apiClient, "request").mockResolvedValue({
      status: 200,
      data: new Blob(['{"type":"FeatureCollection","features":[]}'], {
        type: "application/geo+json",
      }),
      headers: {},
    } as never);

    const result = await downloadSitesGeoJson({ province: "81" });

    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        url: "/exports/sites.geojson",
        params: { province: "81" },
        responseType: "blob",
      }),
    );
    expect(request.mock.calls[0]?.[0]?.headers?.Authorization).toBeUndefined();
    expect(anchor.download).toBe("sites-81.geojson");
    expect(result.filename).toBe("sites-81.geojson");
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:export-url");
  });
});
