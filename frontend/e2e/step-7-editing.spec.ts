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
  expect(collection.features.length).toBeGreaterThan(0);
  await expect(page.getByRole("region", { name: "Seagrass sites interactive map" })).toBeVisible();
  return collection;
}

async function fillCredentials(dialog: Locator, role: Role) {
  await dialog.getByLabel("Email").fill(accounts[role].email);
  await dialog.getByLabel("Password").fill(accounts[role].password);
}

async function signIn(page: Page, role: Role) {
  await page.getByRole("button", { name: "Sign in", exact: true }).first().click();
  const dialog = page.getByRole("dialog");
  await fillCredentials(dialog, role);
  const identityResponse = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith("/api/auth/me"),
  );
  await dialog.getByRole("button", { name: "Sign in", exact: true }).click();
  expect((await identityResponse).ok()).toBeTruthy();
  await expect(page.getByTestId("auth-identity")).toBeVisible();
  await expect(page.getByTestId("auth-role")).toHaveText(role);
}

test("admin can rename a selected Site and viewer retains read-only detail", async ({ page }) => {
  test.setTimeout(90_000);
  const collection = await openWorkspace(page);
  expect(collection.features.some((feature: { properties: { code: string } }) =>
    feature.properties.code === siteCode,
  )).toBeTruthy();

  const table = page.getByRole("table", { name: "Active sites in map view" });
  await page.getByRole("searchbox", { name: "Search sites" }).fill(siteCode);
  const siteButton = table.getByRole("button", { name: new RegExp(`Select site ${siteCode}`) });
  await expect(siteButton).toBeVisible();
  await siteButton.click();

  const detail = page.getByRole("region", { name: "Site detail" });
  await expect(detail).toBeVisible();
  await expect(detail.getByRole("button", { name: "Edit Site" })).toHaveCount(0);
  await signIn(page, "admin");

  const freshDetail = page.waitForResponse((response) =>
    new URL(response.url()).pathname === `/api/sites/${siteCode}` &&
    response.request().method() === "GET",
  );
  await detail.getByRole("button", { name: "Edit Site" }).click();
  const current = await freshDetail;
  expect(current.ok()).toBeTruthy();
  const currentSite = await current.json();
  const renamed = `Step 7 ${siteCode} rename`;
  const nameInput = detail.getByRole("textbox", { name: "Site name" });
  await expect(nameInput).toHaveValue(currentSite.properties.name);
  await nameInput.fill(renamed);

  const { promise: patchPending, resolve: markPatchPending } = Promise.withResolvers<void>();
  const { promise: patchPaused, resolve: releasePatch } = Promise.withResolvers<void>();
  await page.route(`**/api/sites/${siteCode}`, async (route) => {
    if (route.request().method() !== "PATCH") return route.continue();
    markPatchPending();
    await patchPaused;
    await route.continue();
  });
  const patch = page.waitForResponse((response) =>
    new URL(response.url()).pathname === `/api/sites/${siteCode}` &&
    response.request().method() === "PATCH",
  );
  await detail.getByRole("button", { name: "Save name" }).click();
  await patchPending;
  try {
    await detail.getByRole("button", { name: "Close site detail" }).click();
    await expect(detail).toHaveCount(0);
  } finally {
    releasePatch();
  }
  expect((await patch).ok()).toBeTruthy();
  const renamedRow = table.getByRole("button", { name: new RegExp(`Select site ${siteCode}, ${renamed}`) });
  await expect(renamedRow).toBeVisible();
  await expect(renamedRow).toHaveAttribute("aria-pressed", "false");
  await expect(detail).toHaveCount(0);

  await renamedRow.click();
  await expect(detail.getByRole("heading", { name: renamed })).toBeVisible();

  await page.getByRole("button", { name: "Sign out" }).click();
  await signIn(page, "viewer");
  await expect(detail.getByRole("button", { name: "Edit Site" })).toHaveCount(0);
  await expect(detail.getByRole("region", { name: "Survey history" })).toBeVisible();
  await expect(table.getByRole("button", { name: new RegExp(`Select site ${siteCode}, ${renamed}`) })).toBeVisible();
});
