import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";

const accounts = {
  viewer: { email: process.env.E2E_VIEWER_EMAIL!, password: process.env.E2E_VIEWER_PASSWORD! },
  editor: { email: process.env.E2E_EDITOR_EMAIL!, password: process.env.E2E_EDITOR_PASSWORD! },
  admin: { email: process.env.E2E_ADMIN_EMAIL!, password: process.env.E2E_ADMIN_PASSWORD! },
} as const;
const siteCode = "TRG-001";
const editingActions = /^(Create Site|Record Survey|Edit Site|Edit boundary|Retire Site|Create Survey|Edit survey .*|Delete Survey dated .*)$/i;
const siteGeometry = {
  type: "Feature",
  properties: { code: `DENIED-${Date.now()}`, name: "Forbidden write" },
  geometry: {
    type: "Polygon",
    coordinates: [[[99.5, 7.3], [99.51, 7.3], [99.51, 7.31], [99.5, 7.3]]],
  },
};

async function openWorkspace(page: Page) {
  await page.route("https://tiles.openfreemap.org/styles/liberty", (route) =>
    route.fulfill({ contentType: "application/json", body: JSON.stringify({ version: 8, sources: {}, layers: [] }) }),
  );
  const sites = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith("/api/sites.geojson"),
  );
  await page.goto("/");
  expect((await sites).ok()).toBeTruthy();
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

async function apiToken(request: APIRequestContext, role: "viewer" | "editor") {
  const response = await request.post("/api/auth/login", { data: accounts[role] });
  expect(response.status()).toBe(200);
  return (await response.json()).access_token as string;
}

async function expectNoEditingActions(page: Page, detail: Locator) {
  await expect(page.getByRole("button", { name: editingActions })).toHaveCount(0);
  await expect(detail.getByRole("button", { name: editingActions })).toHaveCount(0);
}

test("anonymous, viewer, and editor can browse but cannot edit Sites or Surveys", async ({ page, request }) => {
  test.setTimeout(90_000);
  await openWorkspace(page);
  const table = page.getByRole("table", { name: "Active sites in map view" });
  await page.getByRole("searchbox", { name: "Search sites" }).fill(siteCode);
  await table.getByRole("button", { name: new RegExp(`Select site ${siteCode}`) }).click();
  const detail = page.getByRole("region", { name: "Site detail" });

  await expectNoEditingActions(page, detail);
  const surveyedOn = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
  for (const role of ["viewer", "editor"] as const) {
    const token = await apiToken(request, role);
    await signIn(page, role);
    await expectNoEditingActions(page, detail);
    const headers = { Authorization: `Bearer ${token}` };
    const siteWrite = await request.post("/api/sites", { headers, data: siteGeometry });
    expect(siteWrite.status()).toBe(403);
    const surveyWrite = await request.post(`/api/sites/${siteCode}/surveys`, {
      headers,
      data: { lon: 99.538168, lat: 7.330521, surveyed_on: surveyedOn, cover_percent: 50, species: ["TH"] },
    });
    expect(surveyWrite.status()).toBe(403);
    await page.getByRole("button", { name: "Sign out" }).click();
  }

  const anonymousSiteWrite = await request.post("/api/sites", { data: siteGeometry });
  expect(anonymousSiteWrite.status()).toBe(401);
  const anonymousSurveyWrite = await request.post(`/api/sites/${siteCode}/surveys`, {
    data: { lon: 99.538168, lat: 7.330521, surveyed_on: surveyedOn, cover_percent: 50, species: ["TH"] },
  });
  expect(anonymousSurveyWrite.status()).toBe(401);
});

test("admin can use keyboard editing and recover from validation and server errors at 375px", async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 375, height: 812 });
  await openWorkspace(page);
  const table = page.getByRole("table", { name: "Active sites in map view" });
  await page.getByRole("searchbox", { name: "Search sites" }).fill(siteCode);
  const site = table.getByRole("button", { name: new RegExp(`Select site ${siteCode}`) });
  await site.focus();
  await site.press("Enter");
  const detail = page.getByRole("region", { name: "Site detail" });
  await expect(detail).toBeVisible();
  await signIn(page, "admin");

  const edit = detail.getByRole("button", { name: "Edit Site" });
  await edit.focus();
  await edit.press("Enter");
  const form = detail.getByRole("form", { name: "Edit Site name" });
  await expect(form).toBeVisible();
  const name = form.getByRole("textbox", { name: "Site name" });
  await name.fill("");
  const save = form.getByRole("button", { name: "Save name" });
  await save.focus();
  await save.press("Enter");
  await expect(form.getByRole("alert")).toBeVisible();
  await expect(form.getByRole("alert")).toContainText(/name/i);

  await page.route(`**/api/sites/${siteCode}`, (route) =>
    route.request().method() === "PATCH"
      ? route.fulfill({ status: 403, contentType: "application/json", body: JSON.stringify({ error: { code: "FORBIDDEN", message: "Forbidden", details: {} } }) })
      : route.continue(),
  );
  await name.fill("Retry after error");
  const deniedPatch = page.waitForResponse((response) =>
    new URL(response.url()).pathname === `/api/sites/${siteCode}` && response.request().method() === "PATCH",
  );
  await save.focus();
  await save.press("Enter");
  expect((await deniedPatch).status()).toBe(403);
  await expect(form.getByRole("alert")).toContainText("Forbidden");
  await expect(form).toBeVisible();
  await name.focus();
  await expect(name).toBeFocused();
});
