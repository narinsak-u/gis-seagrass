import { expect, test, type Page } from "@playwright/test";

const accounts = {
  viewer: { email: process.env.E2E_VIEWER_EMAIL!, password: process.env.E2E_VIEWER_PASSWORD! },
  editor: { email: process.env.E2E_EDITOR_EMAIL!, password: process.env.E2E_EDITOR_PASSWORD! },
  admin: { email: process.env.E2E_ADMIN_EMAIL!, password: process.env.E2E_ADMIN_PASSWORD! },
} as const;

async function openWorkspace(page: Page) {
  await page.route("https://tiles.openfreemap.org/styles/liberty", (route) =>
    route.fulfill({ contentType: "application/json", body: JSON.stringify({ version: 8, sources: {}, layers: [] }) }),
  );
  const sitesResponse = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith("/api/sites.geojson"),
  );
  await page.goto("/");
  expect((await sitesResponse).ok()).toBeTruthy();
  await expect(page.getByRole("region", { name: "Seagrass sites interactive map" })).toBeVisible();
}

async function signIn(page: Page, role: keyof typeof accounts) {
  await page.getByRole("button", { name: "Sign in", exact: true }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Email").fill(accounts[role].email);
  await dialog.getByLabel("Password").fill(accounts[role].password);
  const identity = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith("/api/auth/me"),
  );
  await dialog.getByRole("button", { name: "Sign in", exact: true }).click();
  expect((await identity).ok()).toBeTruthy();
  await expect(page.getByTestId("auth-role")).toHaveText(role);
}

function thailandToday() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
}

test("admin creates a dated Survey and sees server validation and refreshed reads", async ({ page }) => {
  test.setTimeout(90_000);
  await openWorkspace(page);
  await signIn(page, "admin");

  const table = page.getByRole("table", { name: "Active sites in map view" });
  await page.getByRole("searchbox", { name: "Search sites" }).fill("TRG-001");
  const historyPromise = page.waitForResponse((response) =>
    new URL(response.url()).pathname === "/api/sites/TRG-001/surveys" && response.request().method() === "GET",
  );
  const siteDetailPromise = page.waitForResponse((response) =>
    new URL(response.url()).pathname === "/api/sites/TRG-001" && response.request().method() === "GET",
  );
  await table.getByRole("button", { name: /Select site TRG-001/ }).click();
  const detail = page.getByRole("region", { name: "Site detail" });
  await expect(detail.getByRole("heading", { level: 2 })).toBeVisible();
  const initialSiteResponse = await siteDetailPromise;
  expect(initialSiteResponse.ok()).toBeTruthy();
  const initialSite = await initialSiteResponse.json();
  const surveyCover = initialSite.properties.siteStatus === "very_good" ? "0" : "100";

  const historyResponse = await historyPromise;
  expect(historyResponse.ok()).toBeTruthy();
  const history = await historyResponse.json();
  expect(history.items.length).toBeGreaterThan(0);
  const historyItems = detail.getByTestId("survey-history-list").locator("[data-survey-id]");
  await expect(historyItems).toHaveCount(history.items.length);
  const knownPoint = history.items[0] as { lon: number; lat: number };

  await detail.getByRole("button", { name: "Record Survey" }).click();
  const form = detail.getByRole("form", { name: "Create Survey" });
  await form.getByLabel("Survey date").fill(thailandToday());
  await form.getByLabel("Cover (%)").fill(surveyCover);
  await form.getByLabel("Longitude").fill(String(knownPoint.lon));
  await form.getByLabel("Latitude").fill(String(knownPoint.lat));
  await form.getByLabel("Species codes").fill("NOT_A_REAL_SPECIES");
  await form.getByLabel("Note (optional)").fill("creation validation workflow");
  const unknownSpeciesResponse = page.waitForResponse((response) =>
    new URL(response.url()).pathname === "/api/sites/TRG-001/surveys" && response.request().method() === "POST",
  );
  await form.getByRole("button", { name: "Save Survey" }).click();
  await expect(form.getByRole("alert")).toContainText(/species/i);
  expect((await unknownSpeciesResponse).ok()).toBe(false);
  await expect(historyItems).toHaveCount(history.items.length);

  await form.getByLabel("Species codes").fill("");
  await form.getByLabel("Longitude").fill(String(knownPoint.lon + 1));
  const outsideSiteResponse = page.waitForResponse((response) =>
    new URL(response.url()).pathname === "/api/sites/TRG-001/surveys" && response.request().method() === "POST",
  );
  await form.getByRole("button", { name: "Save Survey" }).click();
  await expect(form.getByRole("alert")).toContainText(/50 meters/i);
  expect((await outsideSiteResponse).ok()).toBe(false);
  await expect(historyItems).toHaveCount(history.items.length);

  await form.getByLabel("Longitude").fill(String(knownPoint.lon));
  await page.route("**/api/sites/TRG-001/surveys", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    const payload = route.request().postDataJSON() as Record<string, unknown>;
    await route.continue({ postData: JSON.stringify({ ...payload, surveyed_on: "2999-01-01" }) });
  });
  const futureDateResponse = page.waitForResponse((response) =>
    new URL(response.url()).pathname === "/api/sites/TRG-001/surveys" && response.request().method() === "POST",
  );
  await form.getByRole("button", { name: "Save Survey" }).click();
  await expect(form.getByRole("alert")).toBeVisible();
  expect((await futureDateResponse).ok()).toBe(false);
  await expect(form.getByRole("alert")).not.toHaveText("");
  await expect(historyItems).toHaveCount(history.items.length);
  await page.unroute("**/api/sites/TRG-001/surveys");

  await page.route("**/api/sites/TRG-001/surveys", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    const payload = route.request().postDataJSON() as Record<string, unknown>;
    await route.continue({ postData: JSON.stringify({ ...payload, cover_percent: 24.567 }) });
  });
  const precisionResponse = page.waitForResponse((response) =>
    new URL(response.url()).pathname === "/api/sites/TRG-001/surveys" && response.request().method() === "POST",
  );
  await form.getByRole("button", { name: "Save Survey" }).click();
  await expect(form.getByRole("alert")).toBeVisible();
  expect((await precisionResponse).ok()).toBe(false);
  await expect(form.getByRole("alert")).not.toHaveText("");
  await expect(historyItems).toHaveCount(history.items.length);
  await page.unroute("**/api/sites/TRG-001/surveys");

  await form.getByLabel("Longitude").fill("");
  await form.getByLabel("Latitude").fill("");
  await form.getByRole("button", { name: "Place point on map" }).click();
  await expect(form.getByText("Choose a point on the map", { exact: false })).toBeVisible();
  const canvas = page.locator(".maplibregl-canvas");
  const box = await canvas.boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await expect(form.getByRole("button", { name: "Place point on map" })).toBeVisible();
  await expect(form.getByLabel("Longitude")).not.toHaveValue("");
  await expect(form.getByLabel("Latitude")).not.toHaveValue("");
  await form.getByLabel("Longitude").fill(String(knownPoint.lon));
  await form.getByLabel("Latitude").fill(String(knownPoint.lat));

  const createResponse = page.waitForResponse((response) =>
    new URL(response.url()).pathname === "/api/sites/TRG-001/surveys" && response.request().method() === "POST",
  );
  await form.getByLabel("Species codes").fill("");
  await form.getByRole("button", { name: "Save Survey" }).click();
  const created = await createResponse;
  expect(created.ok()).toBeTruthy();
  const write = await created.json();
  const labels: Record<string, string> = {
    very_good: "Very good",
    good: "Good",
    fair: "Fair",
    poor: "Poor",
    no_data: "No data",
  };
  expect(write.siteStatus).toBe(surveyCover === "0" ? "poor" : "very_good");
  expect(write.siteStatus).not.toBe(initialSite.properties.siteStatus);
  await expect(detail.getByText("Survey saved successfully.")).toBeVisible();
  const persisted = detail.getByTestId("survey-history-list").locator(`[data-survey-id="${write.id}"]`);
  await expect(persisted).toContainText(thailandToday());
  await expect(persisted).toContainText("creation validation workflow");
  await expect(persisted).toContainText("Not recorded");
  await expect(detail.getByText(labels[write.siteStatus], { exact: true })).toBeVisible();
  const pointLayer = page.locator('[data-layer="survey-point"]');
  await expect(pointLayer).toContainText("plotted");

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(pointLayer).toContainText("Selected site");
  await signIn(page, "viewer");
  await expect(detail.getByRole("button", { name: "Record Survey" })).toHaveCount(0);
  await expect(pointLayer).toContainText("plotted");
  await page.getByRole("button", { name: "Sign out" }).click();
  await signIn(page, "editor");
  await expect(detail.getByRole("button", { name: "Record Survey" })).toHaveCount(0);
});
