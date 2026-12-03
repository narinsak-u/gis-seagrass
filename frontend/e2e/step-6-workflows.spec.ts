import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";

const accounts = {
  viewer: { email: process.env.E2E_VIEWER_EMAIL!, password: process.env.E2E_VIEWER_PASSWORD! },
  editor: { email: process.env.E2E_EDITOR_EMAIL!, password: process.env.E2E_EDITOR_PASSWORD! },
  admin: { email: process.env.E2E_ADMIN_EMAIL!, password: process.env.E2E_ADMIN_PASSWORD! },
} as const;

const siteCode = "TRG-001";
const statusLabels = {
  very_good: "Very good",
  good: "Good",
  fair: "Fair",
  poor: "Poor",
  no_data: "No data",
} as const;

const surveyLocation = {
  lon: 99.538168,
  lat: 7.330521,
  surveyed_on: "2026-11-23",
  species: ["TH"],
};

async function openWorkspace(page: Page) {
  const sitesResponse = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith("/api/sites.geojson"),
  );
  await page.goto("/");
  const response = await sitesResponse;
  expect(response.ok()).toBeTruthy();
  const collection = await response.json();
  expect(collection.features.length).toBeGreaterThan(0);
  await expect(page.getByRole("region", { name: "Seagrass sites interactive map" })).toBeVisible();
  await expect(page.getByRole("table", { name: "Active sites in map view" })).toBeVisible();
  return { collection, bbox: new URL(response.url()).searchParams.get("bbox") };
}

async function fillCredentials(dialog: Locator, role: keyof typeof accounts) {
  await dialog.getByLabel("Email").fill(accounts[role].email);
  await dialog.getByLabel("Password").fill(accounts[role].password);
}

async function signIn(page: Page, role: keyof typeof accounts) {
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

async function apiToken(request: APIRequestContext, role: keyof typeof accounts) {
  const response = await request.post("/api/auth/login", { data: accounts[role] });
  expect(response.status()).toBe(200);
  return (await response.json()).access_token as string;
}

function polygonCenter(feature: {
  geometry: { coordinates: number[][][][] };
}): [number, number] {
  const ring = feature.geometry.coordinates[0][0];
  const points = ring.slice(0, -1);
  return [
    points.reduce((sum, point) => sum + point[0], 0) / points.length,
    points.reduce((sum, point) => sum + point[1], 0) / points.length,
  ];
}

async function siteCanvasPoint(page: Page, feature: Parameters<typeof polygonCenter>[0]) {
  const [lon, lat] = polygonCenter(feature);
  const canvas = page.getByRole("region", { name: "Seagrass sites interactive map" }).locator("canvas");
  const bounds = await canvas.boundingBox();
  expect(bounds).not.toBeNull();
  const worldPixels = 512 * 2 ** 7.4;
  const centerLat = (8.05 * Math.PI) / 180;
  const siteLat = (lat * Math.PI) / 180;
  const mercatorY = (value: number) => Math.log(Math.tan(Math.PI / 4 + value / 2));
  return {
    canvas,
    x: bounds!.x + bounds!.width / 2 + ((lon - 98.85) * worldPixels) / 360,
    y: bounds!.y + bounds!.height / 2 -
      ((mercatorY(siteLat) - mercatorY(centerLat)) * worldPixels) / (2 * Math.PI),
  };
}

async function sitePolygonIsInteractive(page: Page, feature: Parameters<typeof polygonCenter>[0]) {
  const point = await siteCanvasPoint(page, feature);
  await page.mouse.move(point.x, point.y);
  return point.canvas.evaluate((element) => (element as HTMLCanvasElement).style.cursor === "pointer");
}

async function clickSitePolygon(page: Page, feature: Parameters<typeof polygonCenter>[0]) {
  const point = await siteCanvasPoint(page, feature);
  await expect.poll(async () => {
    await page.mouse.move(point.x, point.y);
    return point.canvas.evaluate((element) => (element as HTMLCanvasElement).style.cursor);
  }, { timeout: 15_000 }).toBe("pointer");
  await page.mouse.click(point.x, point.y);
}

test("E2E-01 public map renders seeded Sites, polygons, and status legend", async ({ page }) => {
  const { collection } = await openWorkspace(page);
  expect(collection.features.some((feature: { geometry: unknown }) => feature.geometry)).toBeTruthy();
  await expect(page.getByRole("complementary", { name: "Site status legend" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Zoom in" })).toBeVisible();
  await expect(page.locator("canvas")).toBeVisible();
});

test("E2E-02 panning reaches Phang Nga and requests only bounded Site geometry", async ({ page }) => {
  const unboundedGeometryRequests: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname.endsWith("/api/sites.geojson") && !url.searchParams.has("bbox")) {
      unboundedGeometryRequests.push(request.url());
    }
  });
  const { bbox: initialBbox } = await openWorkspace(page);
  expect(initialBbox).toBeTruthy();
  const changedRequest = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return url.pathname.endsWith("/api/sites.geojson") && url.searchParams.get("bbox") !== initialBbox;
  });
  const canvas = page.getByRole("region", { name: "Seagrass sites interactive map" }).locator("canvas");
  const bounds = await canvas.boundingBox();
  expect(bounds).not.toBeNull();
  const startX = bounds!.x + bounds!.width / 2;
  const startY = bounds!.y + bounds!.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + 205, startY + 240, { steps: 5 });
  await page.mouse.up();
  const changed = await changedRequest;
  expect(changed.ok()).toBeTruthy();
  const changedUrl = new URL(changed.url());
  expect(changedUrl.searchParams.has("all")).toBeFalsy();
  const bbox = changedUrl.searchParams.get("bbox")!.split(",").map(Number);
  const collection = await changed.json();
  const target = collection.features.find((feature: { properties: { code: string } }) =>
    feature.properties.code === "PNA-004",
  );
  expect(target).toBeTruthy();
  const [lon, lat] = polygonCenter(target);
  expect(bbox).toHaveLength(4);
  expect(lon).toBeGreaterThanOrEqual(bbox[0]);
  expect(lon).toBeLessThanOrEqual(bbox[2]);
  expect(lat).toBeGreaterThanOrEqual(bbox[1]);
  expect(lat).toBeLessThanOrEqual(bbox[3]);
  expect(unboundedGeometryRequests).toEqual([]);
});

test("E2E-03 filtering synchronizes polygons and selecting a row zooms to the same Site", async ({ page }) => {
  test.setTimeout(60_000);
  const { collection, bbox: initialBbox } = await openWorkspace(page);
  const target = collection.features.find((feature: { properties: { code: string } }) =>
    feature.properties.code === siteCode,
  );
  const excluded = collection.features.find((feature: { properties: { code: string } }) =>
    feature.properties.code !== siteCode,
  );
  expect(target).toBeTruthy();
  expect(excluded).toBeTruthy();
  await expect.poll(() => sitePolygonIsInteractive(page, target), { timeout: 15_000 }).toBe(true);
  await expect.poll(() => sitePolygonIsInteractive(page, excluded), { timeout: 15_000 }).toBe(true);
  const table = page.getByRole("table", { name: "Active sites in map view" });
  await page.getByRole("searchbox", { name: "Search sites" }).fill(siteCode);
  const row = table.getByRole("row").filter({ hasText: siteCode });
  await expect(row).toHaveCount(1);
  await expect.poll(() => sitePolygonIsInteractive(page, target), { timeout: 15_000 }).toBe(true);
  await expect.poll(() => sitePolygonIsInteractive(page, excluded), { timeout: 15_000 }).toBe(false);
  const zoomedRequest = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith("/api/sites.geojson"),
  );
  await row.getByRole("button", { name: new RegExp(`Select site ${siteCode}`) }).click();
  const response = await zoomedRequest;
  expect(response.ok()).toBeTruthy();
  await expect(row).toHaveAttribute("aria-current", "true");
  await expect(page.getByRole("region", { name: "Site detail" })).toBeVisible();
  expect(initialBbox).not.toBe(new URL(response.url()).searchParams.get("bbox"));
});
test("E2E-12 shared workspace URLs restore filters, Site selection, and browser history", async ({ page }) => {
  await page.route("https://tiles.openfreemap.org/styles/liberty", (route) =>
    route.fulfill({ contentType: "application/json", body: JSON.stringify({ version: 8, sources: {}, layers: [] }) }),
  );
  const detailResponse = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith(`/api/sites/${siteCode}`),
  );
  await page.goto(`/?site=${siteCode}&province=92&status=poor&q=${siteCode}&token=private`);
  expect((await detailResponse).ok()).toBeTruthy();

  await expect(page.getByLabel("Search sites")).toHaveValue(siteCode);
  await expect(page.getByLabel("Province", { exact: true })).toHaveValue("92");
  await expect(page.getByLabel("Site status", { exact: true })).toHaveValue("poor");
  await expect(page.getByRole("region", { name: "Site detail" })).toBeVisible();
  await expect.poll(() => new URL(page.url()).searchParams.has("token")).toBe(false);
  const sharedPage = await page.context().newPage();
  await sharedPage.route("https://tiles.openfreemap.org/styles/liberty", (route) =>
    route.fulfill({ contentType: "application/json", body: JSON.stringify({ version: 8, sources: {}, layers: [] }) }),
  );
  await sharedPage.goto(page.url());
  await expect(sharedPage.getByLabel("Search sites")).toHaveValue(siteCode);
  await expect(sharedPage.getByRole("region", { name: "Site detail" })).toBeVisible();
  await sharedPage.close();
  await page.reload();
  await expect(page.getByRole("region", { name: "Site detail" })).toBeVisible();
  await page.getByRole("button", { name: "Close site detail" }).click();
  await expect.poll(() => new URL(page.url()).searchParams.has("site")).toBe(false);
  await page.goBack();
  await expect(page.getByRole("region", { name: "Site detail" })).toBeVisible();
  await expect(page.getByLabel("Search sites")).toHaveValue(siteCode);
  await page.goForward();
  await expect(page.getByRole("region", { name: "Site detail" })).toHaveCount(0);
});

test("E2E-13 malformed workspace URL values are ignored", async ({ page }) => {
  await page.route("https://tiles.openfreemap.org/styles/liberty", (route) =>
    route.fulfill({ contentType: "application/json", body: JSON.stringify({ version: 8, sources: {}, layers: [] }) }),
  );
  const collectionResponse = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith("/api/sites.geojson"),
  );
  await page.goto(`/?site=%3Cscript%3E&province=999&status=admin&q=${"x".repeat(101)}`);
  expect((await collectionResponse).ok()).toBeTruthy();
  await expect(page.getByLabel("Search sites")).toHaveValue("");
  await expect(page.getByLabel("Province", { exact: true })).toHaveValue("");
  await expect(page.getByLabel("Site status", { exact: true })).toHaveValue("");
  await expect(page.getByRole("region", { name: "Site detail" })).toHaveCount(0);
  await expect.poll(() => new URL(page.url()).search).toBe("");
});
test("E2E-14 deleted linked Site remains selected with recoverable not-found state", async ({ page }) => {
  await page.route("https://tiles.openfreemap.org/styles/liberty", (route) =>
    route.fulfill({ contentType: "application/json", body: JSON.stringify({ version: 8, sources: {}, layers: [] }) }),
  );
  const missingCode = "ZZZ-999-NOT-FOUND";
  const detailResponse = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith(`/api/sites/${missingCode}`),
  );
  await page.goto(`/?site=${missingCode}`);
  expect((await detailResponse).status()).toBe(404);
  await expect(page.getByRole("region", { name: "Site detail" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Site detail" }).getByRole("alert")).toContainText("Unable to load site detail");
  await expect(page.getByRole("region", { name: "Site detail" })).toContainText(missingCode);
  await expect.poll(() => new URL(page.url()).searchParams.get("site")).toBe(missingCode);
});

test("E2E-09 375px workspace supports keyboard Site selection and detail", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openWorkspace(page);

  const table = page.getByRole("table", { name: "Active sites in map view" });
  await expect(table).toBeVisible();
  await page.getByRole("searchbox", { name: "Search sites" }).fill(siteCode);
  const siteButton = table.getByRole("button", { name: new RegExp(`Select site ${siteCode}`) });
  await expect(siteButton).toBeVisible();
  await siteButton.focus();
  await expect(siteButton).toBeFocused();
  await page.keyboard.press("Enter");

  await expect(siteButton).toHaveAttribute("aria-pressed", "true");
  const detail = page.getByRole("region", { name: "Site detail" });
  await expect(detail).toBeVisible();
  await expect(detail.getByText(siteCode, { exact: true })).toBeVisible();
});

test("E2E-10 moving the map hides stale Sites while the next viewport loads", async ({ page }) => {
  const { bbox: initialBbox } = await openWorkspace(page);
  const { promise: requestStarted, resolve: notifyRequest } = Promise.withResolvers<void>();
  const { promise: responseGate, resolve: releaseResponse } = Promise.withResolvers<void>();
  await page.route("**/api/sites.geojson?**", async (route) => {
    if (new URL(route.request().url()).searchParams.get("bbox") === initialBbox) {
      await route.continue();
      return;
    }
    notifyRequest();
    await responseGate;
    await route.continue();
  });

  const table = page.getByRole("table", { name: "Active sites in map view" });
  await expect(table.getByRole("row").nth(1)).toBeVisible();
  const canvas = page.getByRole("region", { name: "Seagrass sites interactive map" }).locator("canvas");
  const bounds = await canvas.boundingBox();
  expect(bounds).not.toBeNull();
  const x = bounds!.x + bounds!.width / 2;
  const y = bounds!.y + bounds!.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 205, y + 240, { steps: 5 });
  await page.mouse.up();

  await requestStarted;
  await expect(page.getByText("Loading active sites in map view…")).toBeVisible();
  await expect(table).toHaveCount(0);
  releaseResponse();
  await expect(table).toBeVisible();
});

test("E2E-11 Site request failure recovers without refetching every later map view", async ({ page }) => {
  const { bbox: initialBbox } = await openWorkspace(page);
  let failRequests = true;
  const movedRequests: string[] = [];
  await page.route("**/api/sites.geojson?**", async (route) => {
    const url = new URL(route.request().url());
    if (url.searchParams.get("province") === "82") {
      if (failRequests) {
        await route.fulfill({ status: 503, body: "Temporary failure" });
        return;
      }
      if (url.searchParams.get("bbox") !== initialBbox) movedRequests.push(route.request().url());
    }
    await route.continue();
  });

  await page.getByRole("combobox", { name: "Province" }).selectOption("82");
  const error = page.getByRole("alert").filter({ hasText: "Unable to load sites for this map view" });
  await expect(error).toBeVisible();
  failRequests = false;
  const recovered = page.waitForResponse((response) =>
    new URL(response.url()).searchParams.get("province") === "82" && response.status() === 200,
  );
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await recovered;
  await expect(error).toHaveCount(0);

  const changed = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return url.pathname.endsWith("/api/sites.geojson") &&
      url.searchParams.get("province") === "82" &&
      url.searchParams.get("bbox") !== initialBbox;
  });
  const canvas = page.getByRole("region", { name: "Seagrass sites interactive map" }).locator("canvas");
  const bounds = await canvas.boundingBox();
  expect(bounds).not.toBeNull();
  const x = bounds!.x + bounds!.width / 2;
  const y = bounds!.y + bounds!.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 205, y + 240, { steps: 5 });
  await page.mouse.up();
  await changed;
  await page.waitForLoadState("networkidle");
  expect(movedRequests).toHaveLength(1);
});

test("E2E-04 polygon detail shows Site identity and protected Survey history after viewer sign-in", async ({ page }) => {
  test.setTimeout(60_000);
  const { collection } = await openWorkspace(page);
  const feature = collection.features.find((candidate: { properties: { code: string } }) =>
    candidate.properties.code === siteCode,
  );
  expect(feature).toBeTruthy();
  await clickSitePolygon(page, feature);
  const detail = page.getByRole("region", { name: "Site detail" });
  await expect(detail).toBeVisible();
  await expect(detail.getByRole("heading", { name: feature.properties.name })).toBeVisible();
  await expect(detail.getByText(`Code: ${siteCode}`)).toBeVisible();
  await expect(detail.getByText(statusLabels[feature.properties.siteStatus as keyof typeof statusLabels], { exact: true })).toBeVisible();
  const history = page.getByTestId("survey-history-section");
  await expect(history.getByTestId("survey-history-signin-prompt")).toBeVisible();
  await history.getByRole("button", { name: "Sign in to view Survey history" }).click();
  const dialog = page.getByRole("dialog");
  await fillCredentials(dialog, "viewer");
  const identityResponse = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith("/api/auth/me"),
  );
  await dialog.getByRole("button", { name: "Sign in", exact: true }).click();
  expect((await identityResponse).ok()).toBeTruthy();
  await expect(page.getByTestId("auth-role")).toHaveText("viewer");
  const historyList = history.getByRole("list", { name: `Survey history for ${siteCode}` });
  const retry = history.getByRole("button", { name: "Retry" });
  await expect(historyList.or(retry)).toBeVisible({ timeout: 15_000 });
  if (await retry.isVisible()) await retry.click();
  await expect(historyList).toBeVisible({ timeout: 15_000 });
});

test("E2E-05 viewer identity is shown, no write controls appear, and sign-out clears session", async ({ page }) => {
  await openWorkspace(page);
  await signIn(page, "viewer");
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^(Create|Edit|Delete)( Site| Survey)?$/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByTestId("auth-identity")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
});

test("E2E-08 changing accounts hides prior Survey history before new results load", async ({ page }) => {
  await openWorkspace(page);
  await page.getByRole("searchbox", { name: "Search sites" }).fill(siteCode);
  await page.getByRole("button", { name: new RegExp(`Select site ${siteCode}`) }).click();
  const history = page.getByTestId("survey-history-section");
  let requestCount = 0;
  const { promise: editorRequestStarted, resolve: notifyEditorRequest } =
    Promise.withResolvers<void>();
  const { promise: editorResponseGate, resolve: releaseEditorRequest } =
    Promise.withResolvers<void>();
  await page.route(`**/api/sites/${siteCode}/surveys*`, async (route) => {
    requestCount += 1;
    const note = requestCount === 1 ? "VIEWER-SESSION-SURVEY" : "EDITOR-SESSION-SURVEY";
    if (requestCount > 1) {
      notifyEditorRequest();
      await editorResponseGate;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        items: [{
          id: note,
          lon: surveyLocation.lon,
          lat: surveyLocation.lat,
          surveyed_on: surveyLocation.surveyed_on,
          cover_percent: 50,
          species: surveyLocation.species,
          note,
          created_by: null,
          survey_ref: null,
        }],
        total: 1,
        page: 1,
      }),
    });
  });

  await signIn(page, "viewer");
  await expect(history.getByText("VIEWER-SESSION-SURVEY", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(history.getByText("VIEWER-SESSION-SURVEY", { exact: true })).toHaveCount(0);

  await signIn(page, "editor");
  await editorRequestStarted;
  await expect(history.getByText("VIEWER-SESSION-SURVEY", { exact: true })).toHaveCount(0);
  releaseEditorRequest();
  await expect(history.getByText("EDITOR-SESSION-SURVEY", { exact: true })).toBeVisible();
});

test("E2E-06 admin Survey API write is visible in Site history UI", async ({ page, request }) => {
  const token = await apiToken(request, "admin");
  const note = `Playwright E2E ${Date.now()}`;
  const write = await request.post(`/api/sites/${siteCode}/surveys`, {
    headers: { Authorization: `Bearer ${token}` },
    data: {
      ...surveyLocation,
      cover_percent: 63.21,
      note,
    },
  });
  expect(write.status()).toBe(201);
  await openWorkspace(page);
  await signIn(page, "admin");
  await page.getByRole("searchbox", { name: "Search sites" }).fill(siteCode);
  await page.getByRole("button", { name: new RegExp(`Select site ${siteCode}`) }).click();
  await expect(
    page.getByRole("region", { name: "Site detail" }).getByText(statusLabels.good, { exact: true }),
  ).toBeVisible();
  const history = page.getByTestId("survey-history-section");
  await expect(history.getByText(note, { exact: true })).toBeVisible({ timeout: 15_000 });
});

test("map layer checkboxes work by keyboard on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openWorkspace(page);
  const basemap = page.getByRole("combobox", { name: "Basemap" });
  const basemapBounds = await basemap.boundingBox();
  expect(basemapBounds).not.toBeNull();
  expect(basemapBounds!.x + basemapBounds!.width).toBeLessThanOrEqual(375);
  const zoomedViewport = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith("/api/sites.geojson"),
    { timeout: 10_000 },
  );
  await page.getByRole("button", { name: "Zoom in" }).click({ timeout: 10_000 });
  await zoomedViewport;
  const brightStyle = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith("/styles/bright"),
  );
  await basemap.focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(basemap).toHaveValue("bright");
  await brightStyle;

  const layers = page.getByRole("group", { name: "Map layers" });
  const sites = layers.getByRole("checkbox", { name: "Sites" });
  const provinces = layers.getByRole("checkbox", { name: "Provinces" });
  const surveys = layers.getByRole("checkbox", { name: "Surveys" });
  await expect(sites).toBeChecked();
  await expect(provinces).toBeChecked();
  await expect(surveys).toBeChecked();
  await surveys.focus();
  await page.keyboard.press("Space");
  await expect(surveys).not.toBeChecked();
  await sites.focus();
  await page.keyboard.press("Space");
  await expect(sites).not.toBeChecked();
});

test("basemap switching retains camera, layers, selected-Site interaction, and attribution", async ({ page }) => {
  const libertyStyle = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith("/styles/liberty"),
  );
  const { collection } = await openWorkspace(page);
  await libertyStyle;
  const basemap = page.getByRole("group", { name: "Basemap" });
  const selector = basemap.getByRole("combobox", { name: "Basemap" });
  await expect(selector).toHaveValue("liberty");
  await expect(basemap.getByRole("link", { name: "OpenFreeMap" })).toBeVisible();
  await expect(basemap.getByRole("link", { name: "© OpenStreetMap contributors (ODbL)" })).toBeVisible();
  const feature = collection.features[0];
  await clickSitePolygon(page, feature);
  await expect(page.getByRole("region", { name: "Site detail" })).toBeVisible();

  const provinces = page.getByRole("group", { name: "Map layers" }).getByRole("checkbox", { name: "Provinces" });
  await provinces.uncheck();
  const brightStyle = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith("/styles/bright"),
  );
  await selector.selectOption("bright");
  await brightStyle;
  await expect(basemap.getByRole("link", { name: "OpenFreeMap" })).toBeVisible();
  await expect(basemap.getByRole("link", { name: "© OpenStreetMap contributors (ODbL)" })).toBeVisible();
  await clickSitePolygon(page, feature);
  await expect(page.getByRole("region", { name: "Site detail" })).toHaveCount(1);

  const libertyAgain = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith("/styles/liberty"),
  );
  await selector.selectOption("liberty");
  await libertyAgain;
  await expect(basemap.getByRole("link", { name: "OpenFreeMap" })).toBeVisible();
  await expect(basemap.getByRole("link", { name: "© OpenStreetMap contributors (ODbL)" })).toBeVisible();
  await clickSitePolygon(page, feature);
  await expect(page.getByRole("region", { name: "Site detail" })).toBeVisible();
});

test("Survey point popup remains interactive without duplicates after basemap switch", async ({ page }) => {
  await page.route("**/api/surveys.geojson?*", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        type: "FeatureCollection",
        features: [{
          type: "Feature",
          id: "popup-after-switch",
          geometry: { type: "Point", coordinates: [98.85, 8.05] },
          properties: { id: "popup-after-switch" },
        }],
      }),
    });
  });
  await openWorkspace(page);
  await signIn(page, "viewer");
  const zoomIn = page.getByRole("button", { name: "Zoom in" });
  for (let i = 0; i < 5; i += 1) {
    const settled = page.waitForResponse((response) =>
      new URL(response.url()).pathname.endsWith("/api/sites.geojson"),
    );
    await zoomIn.click();
    await settled;
  }
  await expect(page.locator('[data-layer="survey-point"]')).toContainText("1 plotted", { timeout: 10_000 });
  const brightStyle = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith("/styles/bright"),
  );
  await page.getByRole("combobox", { name: "Basemap" }).selectOption("bright");
  await brightStyle;
  const canvas = page.getByRole("region", { name: "Seagrass sites interactive map" }).locator("canvas");
  const bounds = await canvas.boundingBox();
  expect(bounds).not.toBeNull();
  const cx = bounds!.x + bounds!.width / 2;
  const cy = bounds!.y + bounds!.height / 2;
  await expect.poll(async () => {
    await page.mouse.move(cx, cy);
    return canvas.evaluate((element) => (element as HTMLCanvasElement).style.cursor);
  }, { timeout: 15_000 }).toBe("pointer");
  await page.mouse.click(cx, cy);
  await expect(page.locator(".maplibregl-popup")).toHaveCount(1);
  await expect(page.locator(".maplibregl-popup")).toContainText("98.8500, 8.0500");
});

test("failed basemap switch returns to last working style", async ({ page }) => {
  await page.route("https://tiles.openfreemap.org/styles/bright", (route) => route.abort());
  await openWorkspace(page);
  const selector = page.getByRole("combobox", { name: "Basemap" });
  await expect(selector).toHaveValue("liberty");
  const libertyFallback = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith("/styles/liberty"),
  );
  await selector.selectOption("bright");
  await libertyFallback;
  await expect(page.getByRole("status").filter({ hasText: "Returned to the last working style" })).toBeVisible();
  await expect(selector).toHaveValue("liberty");
  await expect(page.locator("canvas")).toBeVisible();
});
test("Bright resource failure before idle returns to Liberty and retains map controls", async ({ page }) => {
  const { collection } = await openWorkspace(page);
  let failedResources = 0;
  await page.route("https://tiles.openfreemap.org/styles/bright", async (route) => {
    const response = await route.fetch();
    const style = await response.json();
    style.sources.openmaptiles.url += "?e2e-failure=1";
    await route.fulfill({ response, json: style });
  });
  await page.route(
    (url) => url.href.includes("/backup_planet?e2e-failure=1"),
    async (route) => {
      failedResources++;
      await route.abort();
    },
  );
  const selector = page.getByRole("combobox", { name: "Basemap" });
  const libertyFallback = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith("/styles/liberty"),
  );
  await selector.selectOption("bright");
  await libertyFallback;
  await expect.poll(() => failedResources).toBe(1);
  await expect(selector).toHaveValue("liberty");
  await expect(page.getByRole("status").filter({ hasText: "Returned to the last working style" })).toBeVisible();
  await expect(page.getByRole("group", { name: "Map layers" }).getByRole("checkbox", { name: "Sites" })).toBeVisible();
  await expect(page.locator("canvas")).toBeVisible();
  await clickSitePolygon(page, collection.features[0]);
  await expect(page.getByRole("region", { name: "Site detail" })).toBeVisible();
});


test("E2E-07 editor role is visible and admin-only Survey API write returns 403", async ({ page, request }) => {
  const token = await apiToken(request, "editor");
  await openWorkspace(page);
  await signIn(page, "editor");
  await expect(page.getByTestId("auth-identity")).toHaveAttribute(
    "aria-label",
    `Signed in as ${accounts.editor.email} (editor)`,
  );
  await expect(page.getByRole("button", { name: /^(Create|Edit|Delete)( Site| Survey)?$/ })).toHaveCount(0);
  const response = await request.post(`/api/sites/${siteCode}/surveys`, {
    headers: { Authorization: `Bearer ${token}` },
    data: {
      ...surveyLocation,
      cover_percent: 60,
      note: `Rejected editor write ${Date.now()}`,
    },
  });
  expect(response.status()).toBe(403);
});

test("authorized viewport Surveys request only at map zoom 12+ with layer enabled", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/surveys.geojson")) requests.push(request.url());
  });
  await openWorkspace(page);
  await expect.poll(() => requests.length).toBe(0);
  await signIn(page, "viewer");
  const zoomIn = page.getByRole("button", { name: "Zoom in" });
  for (let i = 0; i < 4; i += 1) {
    const settled = page.waitForResponse((response) =>
      new URL(response.url()).pathname.endsWith("/api/sites.geojson"),
    );
    await zoomIn.click();
    await settled;
  }
  expect(requests).toHaveLength(0);
  const settled = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith("/api/sites.geojson"),
  );
  await zoomIn.click();
  await settled;
  await expect.poll(() => requests.length, { timeout: 10_000 }).toBeGreaterThan(0);

  const surveys = page.getByRole("checkbox", { name: "Surveys" });
  await surveys.uncheck();
  const requestCount = requests.length;
  const nextSettled = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith("/api/sites.geojson"),
  );
  await zoomIn.click();
  await nextSettled;
  expect(requests).toHaveLength(requestCount);
});

test("viewport Survey points clear on sign-out despite an in-flight response", async ({ page }) => {
  let requestCount = 0;
  const { promise: secondRequestStarted, resolve: notifySecondRequest } = Promise.withResolvers<void>();
  const { promise: secondResponseGate, resolve: releaseSecondResponse } = Promise.withResolvers<void>();
  const { promise: secondResponseSettled, resolve: notifySecondResponse } = Promise.withResolvers<void>();
  await page.route("**/api/surveys.geojson?*", async (route) => {
    requestCount += 1;
    if (requestCount === 2) {
      notifySecondRequest();
      await secondResponseGate;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        type: "FeatureCollection",
        features: [{
          type: "Feature",
          id: `viewport-${requestCount}`,
          geometry: { type: "Point", coordinates: [98.85, 8.05] },
          properties: { id: `viewport-${requestCount}` },
        }],
      }),
    });
    if (requestCount === 2) notifySecondResponse();
  });
  await openWorkspace(page);
  await signIn(page, "viewer");
  const zoomIn = page.getByRole("button", { name: "Zoom in" });
  for (let i = 0; i < 5; i += 1) {
    const settled = page.waitForResponse((response) =>
      new URL(response.url()).pathname.endsWith("/api/sites.geojson"),
    );
    await zoomIn.click();
    await settled;
  }
  const point = page.locator('[data-layer="survey-point"]');
  await expect(point).toContainText("1 plotted");
  const nextSettled = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith("/api/sites.geojson"),
  );
  await zoomIn.click();
  await nextSettled;
  await secondRequestStarted;
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(point).toContainText("Selected site");
  releaseSecondResponse();
  await secondResponseSettled;
  await page.waitForTimeout(250);
  await expect(point).toContainText("Selected site");
  const afterLogout = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith("/api/sites.geojson"),
  );
  await zoomIn.click();
  await afterLogout;
  expect(requestCount).toBe(2);
});

test("Sites toggle hides real MapLibre polygons, selected-Site Survey points render below zoom 12, and 401 clears viewport points", async ({ page }) => {
  test.setTimeout(90_000);
  const viewportSurveyRequests: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.endsWith("/api/surveys.geojson")) {
      viewportSurveyRequests.push(request.url());
    }
  });
  const { collection } = await openWorkspace(page);
  const target = collection.features.find((feature: { properties: { code: string } }) =>
    feature.properties.code === siteCode,
  );
  expect(target).toBeTruthy();
  const [surveyLon, surveyLat] = polygonCenter(target);
  await page.route(`**/api/sites/${siteCode}/surveys?*`, (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({
      items: [{
        id: "selected-site-survey-point",
        lon: surveyLon,
        lat: surveyLat,
        surveyed_on: "2026-11-23",
        cover_percent: 63,
        species: ["TH"],
        note: null,
        created_by: null,
      }],
      total: 1,
      page: 1,
    }),
  }));
  await expect.poll(() => sitePolygonIsInteractive(page, target), { timeout: 15_000 }).toBe(true);
  const layers = page.getByRole("group", { name: "Map layers" });
  const sitesCheckbox = layers.getByRole("checkbox", { name: "Sites" });
  await sitesCheckbox.uncheck();
  await expect.poll(() => sitePolygonIsInteractive(page, target), { timeout: 15_000 }).toBe(false);
  await sitesCheckbox.check();
  await expect.poll(() => sitePolygonIsInteractive(page, target), { timeout: 15_000 }).toBe(true);

  await signIn(page, "viewer");
  await clickSitePolygon(page, target);
  const pointLegend = page.locator('[data-layer="survey-point"]');
  await expect(pointLegend).toContainText("1 plotted", { timeout: 15_000 });
  expect(viewportSurveyRequests).toEqual([]);
  const { canvas, x: pointX, y: pointY } = await siteCanvasPoint(page, target);
  await expect.poll(async () => {
    await page.mouse.move(pointX, pointY);
    return canvas.evaluate((element) => (element as HTMLCanvasElement).style.cursor);
  }, { timeout: 15_000 }).toBe("pointer");
  await page.mouse.click(pointX, pointY);
  await expect(page.locator(".maplibregl-popup")).toContainText(`${surveyLon.toFixed(4)}, ${surveyLat.toFixed(4)}`);
  await expect(page.locator(".maplibregl-popup")).toHaveCount(1);

  await page.getByRole("button", { name: "Close site detail" }).click();
  let viewportCall = 0;
  await page.route("**/api/surveys.geojson?*", async (route) => {
    viewportCall += 1;
    if (viewportCall === 1) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          type: "FeatureCollection",
          features: [{
            type: "Feature",
            id: "vp-auth-1",
            geometry: { type: "Point", coordinates: [98.85, 8.05] },
            properties: { id: "vp-auth-1" },
          }],
        }),
      });
      return;
    }
    await route.fulfill({
      status: 401,
      contentType: "application/json",
      body: JSON.stringify({ error: { code: "UNAUTHORIZED", message: "Session expired", details: {} } }),
    });
  });

  const zoomIn = page.getByRole("button", { name: "Zoom in" });
  for (let i = 0; i < 5; i += 1) {
    const settled = page.waitForResponse((response) =>
      new URL(response.url()).pathname.endsWith("/api/sites.geojson"),
    );
    await zoomIn.click();
    await settled;
  }
  await expect(pointLegend).toContainText("1 plotted", { timeout: 10_000 });
  const nextSettled = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith("/api/sites.geojson"),
  );
  await zoomIn.click();
  await nextSettled;
  await expect(page.getByTestId("auth-identity")).toHaveCount(0, { timeout: 10_000 });
  await expect(pointLegend).toContainText("Selected site");
});

test("direct URL for a Site outside the initial viewport fetches by code and fits its geometry", async ({ page }) => {
  await page.route("https://tiles.openfreemap.org/styles/liberty", (route) =>
    route.fulfill({ contentType: "application/json", body: JSON.stringify({ version: 8, sources: {}, layers: [] }) }),
  );
  const unboundedRequests: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname.endsWith("/api/sites.geojson") && !url.searchParams.has("bbox")) {
      unboundedRequests.push(request.url());
    }
  });
  const initialViewportResponse = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith("/api/sites.geojson"),
  );
  const detailResponse = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith("/api/sites/PNA-004"),
  );
  const fittedViewport = page.waitForResponse(async (response) => {
    const url = new URL(response.url());
    if (!url.pathname.endsWith("/api/sites.geojson") || url.searchParams.get("province") !== "82") {
      return false;
    }
    const body = await response.json().catch(() => null);
    return Boolean(body?.features?.some((f: { properties: { code: string } }) => f.properties.code === "PNA-004"));
  });
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/?site=PNA-004&province=82");
  const initialResponse = await initialViewportResponse;
  expect(initialResponse.ok()).toBeTruthy();
  const initialUrl = new URL(initialResponse.url());
  const initialBbox = initialUrl.searchParams.get("bbox")!.split(",").map(Number);
  const initialCollection = await initialResponse.json();
  expect(initialCollection.features.some((f: { properties: { code: string } }) => f.properties.code === "PNA-004")).toBe(false);
  const detail = await detailResponse;
  expect(detail.ok()).toBeTruthy();
  const site = await detail.json();
  const positions: number[][] = [];
  const collectPositions = (value: unknown) => {
    if (!Array.isArray(value)) return;
    if (value.length >= 2 && typeof value[0] === "number" && typeof value[1] === "number") {
      positions.push(value as number[]);
      return;
    }
    value.forEach(collectPositions);
  };
  collectPositions(site.geometry.coordinates);
  expect(positions.length).toBeGreaterThan(0);
  const siteBounds = [
    Math.min(...positions.map(([lon]) => lon)),
    Math.min(...positions.map(([, lat]) => lat)),
    Math.max(...positions.map(([lon]) => lon)),
    Math.max(...positions.map(([, lat]) => lat)),
  ];
  expect(siteBounds[2] < initialBbox[0] || siteBounds[0] > initialBbox[2] ||
    siteBounds[3] < initialBbox[1] || siteBounds[1] > initialBbox[3]).toBe(true);
  expect((await fittedViewport).ok()).toBeTruthy();
  await expect(page.getByLabel("Province", { exact: true })).toHaveValue("82");
  await expect(page.getByRole("region", { name: "Site detail" })).toContainText("PNA-004");
  expect(unboundedRequests).toEqual([]);
});

test("map and table show initial loading, empty results, and recover from viewport errors", async ({ page }) => {
  const { promise: requestStarted, resolve: notifyRequest } = Promise.withResolvers<void>();
  const { promise: responseGate, resolve: releaseResponse } = Promise.withResolvers<void>();
  let attempts = 0;
  await page.route("**/api/sites.geojson?*", async (route) => {
    attempts += 1;
    if (attempts === 1) {
      notifyRequest();
      await responseGate;
      await route.fulfill({ status: 503, body: "Temporary failure" });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/geo+json",
      body: JSON.stringify({ type: "FeatureCollection", features: [] }),
    });
  });
  await page.goto("/");
  await requestStarted;
  await expect(page.getByRole("status").filter({ hasText: "Loading active sites in view…" })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Loading active sites in map view…" })).toBeVisible();
  releaseResponse();
  await expect(page.getByRole("alert").filter({ hasText: "Unable to load sites for this area" })).toBeVisible();
  await expect(page.getByRole("alert").filter({ hasText: "Unable to load sites for this map view" })).toBeVisible();
  await page.getByRole("button", { name: "Retry request" }).click();
  await expect(page.getByRole("status").filter({ hasText: "No active sites in this view" })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "No active sites in this map view" })).toBeVisible();
  expect(attempts).toBe(2);
});

test("Site detail and Survey history show loading, recoverable errors, and explicit no-history state", async ({ page }) => {
  const detailStarted = Promise.withResolvers<void>();
  const detailGate = Promise.withResolvers<void>();
  const historyStarted = Promise.withResolvers<void>();
  const historyGate = Promise.withResolvers<void>();
  let detailAttempts = 0;
  let historyAttempts = 0;
  await openWorkspace(page);
  await signIn(page, "viewer");
  await page.route(`**/api/sites/${siteCode}`, async (route) => {
    detailAttempts += 1;
    if (detailAttempts === 1) {
      detailStarted.resolve();
      await detailGate.promise;
      await route.fulfill({ status: 503, body: "Temporary failure" });
      return;
    }
    await route.continue();
  });
  await page.route(`**/api/sites/${siteCode}/surveys?*`, async (route) => {
    historyAttempts += 1;
    if (historyAttempts === 1) {
      historyStarted.resolve();
      await historyGate.promise;
      await route.fulfill({ status: 503, body: "Temporary failure" });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ items: [], total: 0, page: 1 }),
    });
  });
  await page.getByRole("searchbox", { name: "Search sites" }).fill(siteCode);
  await page.getByRole("button", { name: new RegExp(`Select site ${siteCode}`) }).click();
  await Promise.all([detailStarted.promise, historyStarted.promise]);
  const detailPanel = page.getByRole("region", { name: "Site detail" });
  const history = page.getByTestId("survey-history-section");
  await expect(detailPanel.getByRole("status").filter({ hasText: "Loading site details…" })).toBeVisible();
  detailGate.resolve();
  await expect(detailPanel.getByRole("alert").filter({ hasText: "Unable to load site detail" })).toBeVisible();
  await detailPanel.getByRole("button", { name: "Retry" }).click();
  await expect(detailPanel.getByRole("alert").filter({ hasText: "Unable to load site detail" })).toHaveCount(0);
  await expect(history.getByTestId("survey-history-loading")).toBeVisible();
  historyGate.resolve();
  await expect(history.getByTestId("survey-history-error")).toBeVisible();
  await history.getByRole("button", { name: "Retry" }).click();
  await expect(history.getByTestId("survey-history-empty")).toContainText("No surveys recorded for this site yet");
  expect(detailAttempts).toBe(2);
  expect(historyAttempts).toBe(2);
});

test("375px map, detail, and sign-in views never overflow the page horizontally", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openWorkspace(page);
  const expectNoHorizontalOverflow = async () => {
    await expect.poll(() => page.evaluate(() => ({
      document: document.documentElement.scrollWidth,
      body: document.body.scrollWidth,
      viewport: window.innerWidth,
    }))).toEqual({ document: 375, body: 375, viewport: 375 });
  };
  await expectNoHorizontalOverflow();
  await page.getByRole("searchbox", { name: "Search sites" }).fill(siteCode);
  await page.getByRole("button", { name: new RegExp(`Select site ${siteCode}`) }).click();
  await expect(page.getByRole("region", { name: "Site detail" })).toBeVisible();
  await expectNoHorizontalOverflow();
  await page.getByRole("button", { name: "Sign in", exact: true }).first().click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expectNoHorizontalOverflow();
  for (const control of [
    page.getByRole("button", { name: "Zoom in" }),
    page.getByRole("button", { name: "Zoom out" }),
    page.getByRole("combobox", { name: "Basemap" }),
  ]) {
    const bounds = await control.boundingBox();
    expect(bounds).not.toBeNull();
    expect(bounds!.x).toBeGreaterThanOrEqual(0);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(375);
  }
});

