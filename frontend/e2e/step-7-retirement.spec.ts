import { expect, test, type Locator, type Page } from "@playwright/test";

const accounts = {
  viewer: { email: process.env.E2E_VIEWER_EMAIL!, password: process.env.E2E_VIEWER_PASSWORD! },
  admin: { email: process.env.E2E_ADMIN_EMAIL!, password: process.env.E2E_ADMIN_PASSWORD! },
} as const;

type Role = keyof typeof accounts;
const siteCode = "TRG-001";

async function openWorkspace(page: Page) {
  await page.route("https://tiles.openfreemap.org/styles/liberty", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ version: 8, sources: {}, layers: [] }),
    }),
  );
  const sitesResponse = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith("/api/sites.geojson"),
  );
  await page.goto("/");
  const response = await sitesResponse;
  expect(response.ok()).toBeTruthy();
  const collection = await response.json();
  expect(collection.features.some((feature: { properties: { code: string } }) =>
    feature.properties.code === siteCode,
  )).toBeTruthy();
  await expect(page.getByRole("region", { name: "Seagrass sites interactive map" })).toBeVisible();
}

async function signIn(page: Page, role: Role) {
  await page.getByRole("button", { name: "Sign in", exact: true }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Email").fill(accounts[role].email);
  await dialog.getByLabel("Password").fill(accounts[role].password);
  const identityResponse = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith("/api/auth/me"),
  );
  await dialog.getByRole("button", { name: "Sign in", exact: true }).click();
  expect((await identityResponse).ok()).toBeTruthy();
  await expect(page.getByTestId("auth-role")).toHaveText(role);
}

async function selectSite(page: Page) {
  const table = page.getByRole("table", { name: "Active sites in map view" });
  await page.getByRole("searchbox", { name: "Search sites" }).fill(siteCode);
  const siteButton = table.getByRole("button", { name: new RegExp(`Select site ${siteCode}`) });
  await expect(siteButton).toBeVisible();
  await siteButton.click();
  return { table, detail: page.getByRole("region", { name: "Site detail" }) };
}

async function confirmRetirement(page: Page, detail: Locator) {
  page.once("dialog", (dialog) => dialog.accept());
  await detail.getByRole("button", { name: "Retire Site" }).click();
}

test("retirement cancellation makes no write and viewers have no Retire action", async ({ page }) => {
  await openWorkspace(page);
  const { detail } = await selectSite(page);
  let deleteCount = 0;
  await page.route(`**/api/sites/${siteCode}`, (route) => {
    if (route.request().method() === "DELETE") deleteCount += 1;
    return route.continue();
  });
  await signIn(page, "viewer");
  await expect(detail.getByRole("button", { name: "Retire Site" })).toHaveCount(0);
  await page.getByRole("button", { name: "Sign out" }).click();
  await signIn(page, "admin");
  await expect(detail.getByRole("button", { name: "Retire Site" })).toBeVisible();

  page.once("dialog", (dialog) => dialog.dismiss());
  await detail.getByRole("button", { name: "Retire Site" }).click();
  expect(deleteCount).toBe(0);
  await expect(detail).toBeVisible();
});

test("linked Surveys and forbidden retirement leave the Site selected", async ({ page }) => {
  await openWorkspace(page);
  const { detail } = await selectSite(page);
  await signIn(page, "admin");
  let deleteStatus = 409;
  await page.route(`**/api/sites/${siteCode}`, async (route) => {
    if (route.request().method() !== "DELETE") return route.continue();
    await route.fulfill({
      status: deleteStatus,
      contentType: "application/json",
      body: JSON.stringify({ error: {
        code: deleteStatus === 409 ? "SITE_HAS_SURVEYS" : "FORBIDDEN",
        message: deleteStatus === 409
          ? "A Site with linked Surveys cannot be retired."
          : "Insufficient permissions",
        details: {},
      } }),
    });
  });

  await confirmRetirement(page, detail);
  await expect(detail.getByRole("alert")).toContainText("linked Surveys");
  await expect(detail).toBeVisible();

  deleteStatus = 403;
  await confirmRetirement(page, detail);
  await expect(detail.getByRole("alert")).toContainText("Forbidden");
  await expect(page.getByTestId("auth-role")).toHaveText("admin");
  await expect(detail).toBeVisible();
});

test("confirmed retirement removes the Site from active reads without changing filters or camera", async ({ page }) => {
  let lastBbox: string | null = null;
  page.on("response", (response) => {
    const url = new URL(response.url());
    if (url.pathname.endsWith("/api/sites.geojson")) lastBbox = url.searchParams.get("bbox");
  });
  await openWorkspace(page);
  await signIn(page, "admin");
  let retired = false;
  await page.route("**/api/sites.geojson**", async (route) => {
    const response = await route.fetch();
    const collection = await response.json();
    if (retired) {
      collection.features = collection.features.filter(
        (feature: { properties: { code: string } }) => feature.properties.code !== siteCode,
      );
    }
    await route.fulfill({ status: response.status(), contentType: "application/json", body: JSON.stringify(collection) });
  });
  const { table, detail } = await selectSite(page);
  const startBbox = lastBbox;
  expect(startBbox).toBeTruthy();
  const canvas = page.getByRole("region", { name: "Seagrass sites interactive map" }).locator("canvas");
  const bounds = await canvas.boundingBox();
  expect(bounds).not.toBeNull();
  const startX = bounds!.x + bounds!.width / 2;
  const startY = bounds!.y + bounds!.height / 2;
  const movedViewport = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return url.pathname.endsWith("/api/sites.geojson") && url.searchParams.get("bbox") !== startBbox;
  });
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + 205, startY + 240, { steps: 5 });
  await page.mouse.up();
  const moved = await movedViewport;
  expect(moved.ok()).toBeTruthy();
  const cameraBbox = new URL(moved.url()).searchParams.get("bbox");
  expect(cameraBbox).toBeTruthy();
  expect(cameraBbox).not.toBe(startBbox);
  await page.route(`**/api/sites/${siteCode}`, async (route) => {
    if (route.request().method() !== "DELETE") return route.continue();
    retired = true;
    await route.fulfill({ status: 204, body: "" });
  });

  const deleteResponse = page.waitForResponse((response) =>
    new URL(response.url()).pathname === `/api/sites/${siteCode}` && response.request().method() === "DELETE",
  );
  const activeSitesRefresh = page.waitForResponse((response) =>
    retired &&
    new URL(response.url()).pathname.endsWith("/api/sites.geojson") &&
    response.request().method() === "GET",
  );
  await confirmRetirement(page, detail);
  expect((await deleteResponse).status()).toBe(204);
  const refreshed = await activeSitesRefresh;
  expect(refreshed.ok()).toBeTruthy();
  expect(new URL(refreshed.url()).searchParams.get("bbox")).toBe(cameraBbox);
  const collection = await refreshed.json();
  expect(collection.features.some((feature: { properties: { code: string } }) =>
    feature.properties.code === siteCode,
  )).toBeFalsy();
  await expect(detail).toHaveCount(0);
  await expect(table.getByRole("button", { name: new RegExp(`Select site ${siteCode}`) })).toHaveCount(0);
  await expect(page.getByRole("searchbox", { name: "Search sites" })).toHaveValue(siteCode);
  await expect(page.getByRole("region", { name: "Seagrass sites interactive map" })).toBeVisible();
});

test("Edit Site stays disabled while retirement is pending", async ({ page }) => {
  await openWorkspace(page);
  const { detail } = await selectSite(page);
  await signIn(page, "admin");
  const { promise: deletePending, resolve: markDeletePending } = Promise.withResolvers<void>();
  const { promise: responsePaused, resolve: releaseResponse } = Promise.withResolvers<void>();
  await page.route(`**/api/sites/${siteCode}`, async (route) => {
    if (route.request().method() !== "DELETE") return route.continue();
    markDeletePending();
    await responsePaused;
    await route.fulfill({ status: 204, body: "" });
  });

  page.once("dialog", (dialog) => dialog.accept());
  await detail.getByRole("button", { name: "Retire Site" }).click();
  await deletePending;
  await expect(detail.getByRole("button", { name: "Edit Site" })).toBeDisabled();
  releaseResponse();
  await expect(detail).toHaveCount(0);
});

test("a matching-session 401 signs out after selection changes", async ({ page }) => {
  await openWorkspace(page);
  const { detail } = await selectSite(page);
  await signIn(page, "admin");
  const { promise: deletePending, resolve: markDeletePending } = Promise.withResolvers<void>();
  const { promise: responsePaused, resolve: releaseResponse } = Promise.withResolvers<void>();
  await page.route(`**/api/sites/${siteCode}`, async (route) => {
    if (route.request().method() !== "DELETE") return route.continue();
    markDeletePending();
    await responsePaused;
    await route.fulfill({
      status: 401,
      contentType: "application/json",
      body: JSON.stringify({ error: { code: "UNAUTHORIZED", message: "Authentication required", details: {} } }),
    });
  });

  page.once("dialog", (dialog) => dialog.accept());
  await detail.getByRole("button", { name: "Retire Site" }).click();
  await deletePending;
  await detail.getByRole("button", { name: "Close site detail" }).click();
  releaseResponse();
  await expect(page.getByRole("button", { name: "Sign in", exact: true }).first()).toBeVisible();
});

test("a stale 401 cannot sign out a newer session", async ({ page }) => {
  await openWorkspace(page);
  const { detail } = await selectSite(page);
  await signIn(page, "admin");
  const { promise: deletePending, resolve: markDeletePending } = Promise.withResolvers<void>();
  const { promise: responsePaused, resolve: releaseResponse } = Promise.withResolvers<void>();
  await page.route(`**/api/sites/${siteCode}`, async (route) => {
    if (route.request().method() !== "DELETE") return route.continue();
    markDeletePending();
    await responsePaused;
    await route.fulfill({
      status: 401,
      contentType: "application/json",
      body: JSON.stringify({ error: { code: "UNAUTHORIZED", message: "Authentication required", details: {} } }),
    });
  });

  page.once("dialog", (dialog) => dialog.accept());
  const deleteResponse = page.waitForResponse((response) =>
    new URL(response.url()).pathname === `/api/sites/${siteCode}` && response.request().method() === "DELETE",
  );
  await detail.getByRole("button", { name: "Retire Site" }).click();
  await deletePending;
  await detail.getByRole("button", { name: "Close site detail" }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await signIn(page, "viewer");
  releaseResponse();
  expect((await deleteResponse).status()).toBe(401);
  await expect(page.getByTestId("auth-role")).toHaveText("viewer");
});

