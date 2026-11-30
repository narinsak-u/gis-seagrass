import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiClientError, apiClient } from "@/src/lib/api";
import { retireSite } from "../api";

afterEach(() => vi.restoreAllMocks());

describe("Site retirement API", () => {
  it("sends an authenticated DELETE and accepts the empty 204 response", async () => {
    const controller = new AbortController();
    const request = vi.spyOn(apiClient, "request").mockResolvedValue({
      status: 204,
      data: undefined,
    } as never);

    await expect(retireSite({
      code: "TRG/001",
      token: "current-session-token",
      signal: controller.signal,
    })).resolves.toBeUndefined();

    expect(request).toHaveBeenCalledWith(expect.objectContaining({
      url: "/sites/TRG%2F001",
      method: "DELETE",
      signal: controller.signal,
      headers: { Authorization: "Bearer current-session-token" },
    }));
  });

  it.each([
    [401, "UNAUTHORIZED"],
    [403, "FORBIDDEN"],
    [409, "SITE_HAS_SURVEYS"],
  ])("preserves HTTP %i errors for the retirement panel", async (status, code) => {
    vi.spyOn(apiClient, "request").mockRejectedValue({
      isAxiosError: true,
      response: {
        status,
        data: { error: { code, message: "Site cannot be retired", details: {} } },
      },
    });

    await expect(retireSite({ code: "TRG-001", token: "token" })).rejects.toMatchObject({
      status,
      code,
      message: "Site cannot be retired",
    } satisfies Partial<ApiClientError>);
  });
});
