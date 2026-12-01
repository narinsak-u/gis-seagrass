import { expect, type APIRequestContext, type Page } from "@playwright/test";

export const accounts = {
  viewer: { email: process.env.E2E_VIEWER_EMAIL!, password: process.env.E2E_VIEWER_PASSWORD! },
  editor: { email: process.env.E2E_EDITOR_EMAIL!, password: process.env.E2E_EDITOR_PASSWORD! },
  admin: { email: process.env.E2E_ADMIN_EMAIL!, password: process.env.E2E_ADMIN_PASSWORD! },
} as const;

export type Role = keyof typeof accounts;

const tokenCache = new Map<Role, string>();
let rateLimitRemaining: number | null = null;
let rateLimitResetAt = 0;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function recordRateLimitHeaders(headers: Record<string, string>, status: number): void {
  if (status === 429) {
    rateLimitRemaining = 0;
    const retryAfter = Number(headers["retry-after"]);
    rateLimitResetAt =
      Date.now() + (Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 5_000);
    return;
  }

  const remaining = Number(headers["x-ratelimit-remaining"]);
  const reset = Number(headers["x-ratelimit-reset"]);
  if (Number.isFinite(remaining) && Number.isFinite(reset)) {
    rateLimitRemaining = remaining;
    rateLimitResetAt = Date.now() + reset * 1000;
  }
}

export async function ensureLoginQuota(minNeeded = 1): Promise<void> {
  if (rateLimitRemaining !== null && rateLimitRemaining < minNeeded && Date.now() < rateLimitResetAt) {
    await sleep(rateLimitResetAt - Date.now() + 1_000);
    rateLimitRemaining = null;
  }
}

export async function signIn(page: Page, role: Role): Promise<string> {
  await ensureLoginQuota(1);
  await page.getByRole("button", { name: "Sign in", exact: true }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Email").fill(accounts[role].email);
  await dialog.getByLabel("Password").fill(accounts[role].password);

  for (let attempt = 0; attempt < 10; attempt += 1) {
    const loginPromise = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname.endsWith("/api/auth/login") &&
        response.request().method() === "POST",
    );
    await dialog.getByRole("button", { name: "Sign in", exact: true }).click();
    const login = await loginPromise;
    recordRateLimitHeaders(login.headers(), login.status());
    if (login.status() === 429) {
      await sleep(Math.max(1_000, rateLimitResetAt - Date.now() + 1_000));
      continue;
    }

    expect(login.ok()).toBeTruthy();
    const { access_token: token } = (await login.json()) as { access_token: string };
    tokenCache.set(role, token);
    await expect(page.getByTestId("auth-identity")).toBeVisible();
    await expect(page.getByTestId("auth-role")).toHaveText(role);
    return token;
  }

  throw new Error(`Exceeded retry attempts signing in as ${role} due to login throttling.`);
}

export async function apiToken(request: APIRequestContext, role: Role): Promise<string> {
  const cached = tokenCache.get(role);
  if (cached) return cached;

  for (let attempt = 0; attempt < 10; attempt += 1) {
    await ensureLoginQuota(1);
    const response = await request.post("/api/auth/login", { data: accounts[role] });
    recordRateLimitHeaders(response.headers(), response.status());
    if (response.status() === 429) {
      await sleep(Math.max(1_000, rateLimitResetAt - Date.now() + 1_000));
      continue;
    }

    expect(response.status()).toBe(200);
    const { access_token: token } = (await response.json()) as { access_token: string };
    tokenCache.set(role, token);
    return token;
  }

  throw new Error(`Exceeded retry attempts fetching API token for ${role} due to login throttling.`);
}
