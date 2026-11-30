import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

const accounts = {
  viewer: { email: process.env.E2E_VIEWER_EMAIL!, password: process.env.E2E_VIEWER_PASSWORD! },
  editor: { email: process.env.E2E_EDITOR_EMAIL!, password: process.env.E2E_EDITOR_PASSWORD! },
  admin: { email: process.env.E2E_ADMIN_EMAIL!, password: process.env.E2E_ADMIN_PASSWORD! },
} as const;

type Role = keyof typeof accounts;
const siteCode = "TRG-001";
const surveyLocation = { lon: 99.538168, lat: 7.330521, species: ["TH"] };
const statusLabels = {
  very_good: "Very good",
  good: "Good",
  fair: "Fair",
  poor: "Poor",
  no_data: "No data",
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

async function apiToken(request: APIRequestContext, role: Role) {
  const response = await request.post("/api/auth/login", { data: accounts[role] });
  expect(response.status()).toBe(200);
  return (await response.json()).access_token as string;
}


test("E7 Survey deletion confirms, preserves cancel, refreshes status and points, and denies non-admin roles", async ({ page, request }) => {
  test.setTimeout(90_000);
  const adminToken = await apiToken(request, "admin");
  const editorToken = await apiToken(request, "editor");
  const viewerToken = await apiToken(request, "viewer");
  const beforeResponse = await request.get(`/api/sites/${siteCode}`);
  expect(beforeResponse.ok()).toBeTruthy();
  const before = await beforeResponse.json();
  const surveyedOn = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Bangkok",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const note = `Delete Survey E2E ${Date.now()}`;
  const created = await request.post(`/api/sites/${siteCode}/surveys`, {
    headers: { Authorization: `Bearer ${adminToken}` },
    data: { ...surveyLocation, surveyed_on: surveyedOn, cover_percent: 0, note },
  });
  expect(created.status()).toBe(201);
  const survey = await created.json();
  const surveyId = String(survey.id);

  for (const token of [editorToken, viewerToken]) {
    const denied = await request.delete(`/api/surveys/${surveyId}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(denied.status()).toBe(403);
  }

  await openWorkspace(page);
  await page.getByRole("searchbox", { name: "Search sites" }).fill(siteCode);
  await page.getByRole("button", { name: new RegExp(`Select site ${siteCode}`) }).click();
  const detail = page.getByRole("region", { name: "Site detail" });
  const history = page.getByTestId("survey-history-section");

  for (const role of ["editor", "viewer"] as const) {
    await signIn(page, role);
    await expect(history.getByText(note, { exact: true })).toBeVisible({ timeout: 15_000 });
    await expect(detail.getByRole("button", { name: /^Delete Survey dated/ })).toHaveCount(0);
    await page.getByRole("button", { name: "Sign out" }).click();
  }

  await signIn(page, "admin");
  const surveyRow = history.locator(`[data-survey-id="${surveyId}"]`);
  await expect(surveyRow.getByText(note, { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(detail.getByText("Poor", { exact: true })).toBeVisible();
  const deleteUrl = `**/api/surveys/${surveyId}`;
  const { promise: deleteStarted, resolve: notifyDeleteStarted } = Promise.withResolvers<void>();
  const { promise: releaseUnauthorized, resolve: sendUnauthorized } = Promise.withResolvers<void>();
  await page.route(deleteUrl, async (route) => {
    notifyDeleteStarted();
    await releaseUnauthorized;
    await route.fulfill({
      status: 401,
      contentType: "application/json",
      body: JSON.stringify({ error: { code: "UNAUTHORIZED", message: "Expired session", details: {} } }),
    });
  });
  const deleteResponse = page.waitForResponse((response) =>
    new URL(response.url()).pathname === `/api/surveys/${surveyId}` && response.request().method() === "DELETE",
  );
  page.once("dialog", (dialog) => dialog.accept());
  await surveyRow.getByRole("button", { name: `Delete Survey dated ${surveyedOn}` }).click();
  await deleteStarted;
  await page.getByRole("button", { name: "Sign out" }).click();
  await signIn(page, "viewer");
  sendUnauthorized();
  expect((await deleteResponse).status()).toBe(401);
  await expect(page.getByTestId("auth-role")).toHaveText("viewer");
  await expect(history.locator(`[data-survey-id="${surveyId}"]`).getByText(note, { exact: true })).toBeVisible();
  await expect(
    history.locator('[data-testid="survey-history-complete-coverage"], [data-testid="survey-history-partial-coverage"]'),
  ).toContainText(/map/);
  await page.unroute(deleteUrl);
  await page.getByRole("button", { name: "Sign out" }).click();
  await signIn(page, "admin");

  await page.route(deleteUrl, (route) => route.fulfill({
    status: 403,
    contentType: "application/json",
    body: JSON.stringify({ error: { code: "FORBIDDEN", message: "Denied", details: {} } }),
  }));
  page.once("dialog", (dialog) => dialog.accept());
  await surveyRow.getByRole("button", { name: `Delete Survey dated ${surveyedOn}` }).click();
  await expect(surveyRow.getByTestId("survey-delete-error")).toBeVisible();
  await expect(surveyRow).toBeVisible();
  await page.unroute(deleteUrl);


  const pointLegend = page.getByRole("complementary", { name: "Site status legend" }).locator('[data-layer="survey-point"]');
  const legendButton = page.getByRole("button", { name: "Legend" });
  if (await legendButton.isVisible()) await legendButton.click();
  await expect(pointLegend).toContainText("plotted");
  const pointsBefore = await pointLegend.innerText();

  page.once("dialog", (dialog) => dialog.dismiss());
  await surveyRow.getByRole("button", { name: `Delete Survey dated ${surveyedOn}` }).click();
  await expect(surveyRow).toBeVisible();
  expect(await pointLegend.innerText()).toBe(pointsBefore);
  await expect(detail.getByText("Poor", { exact: true })).toBeVisible();

  const viewportRefresh = page.waitForResponse((response) =>
    response.request().method() === "GET" && new URL(response.url()).pathname.endsWith("/api/sites.geojson"),
  );
  page.once("dialog", (dialog) => dialog.accept());
  const deletion = page.waitForResponse((response) =>
    response.request().method() === "DELETE" && new URL(response.url()).pathname === `/api/surveys/${surveyId}`,
  );
  await surveyRow.getByRole("button", { name: `Delete Survey dated ${surveyedOn}` }).click();
  expect((await deletion).status()).toBe(204);
  const refreshedViewport = await viewportRefresh;
  expect(refreshedViewport.ok()).toBeTruthy();
  const refreshedFeature = (await refreshedViewport.json()).features.find(
    (feature: { properties: { code: string } }) => feature.properties.code === siteCode,
  );
  expect(refreshedFeature.properties.siteStatus).toBe(before.properties.siteStatus);
  await expect(surveyRow).toHaveCount(0);
  await expect(detail.getByText(statusLabels[before.properties.siteStatus as keyof typeof statusLabels], { exact: true })).toBeVisible({ timeout: 15_000 });
  const persisted = await request.get(`/api/sites/${siteCode}/surveys?page=1&pageSize=100`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  expect(persisted.ok()).toBeTruthy();
  expect((await persisted.json()).items.some((item: { id: string | number }) => String(item.id) === surveyId)).toBe(false);
});
