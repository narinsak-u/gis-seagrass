import { expect, test, type Page } from "@playwright/test";

const accounts = {
  viewer: { email: process.env.E2E_VIEWER_EMAIL!, password: process.env.E2E_VIEWER_PASSWORD! },
  admin: { email: process.env.E2E_ADMIN_EMAIL!, password: process.env.E2E_ADMIN_PASSWORD! },
} as const;

type Position = [number, number];
type Polygon = { type: "Polygon"; coordinates: Position[][] };
type MultiPolygon = { type: "MultiPolygon"; coordinates: Position[][][] };
type BoundaryGeometry = Polygon | MultiPolygon;

async function openWorkspace(page: Page) {
  await page.route("https://tiles.openfreemap.org/styles/liberty", (route) =>
    route.fulfill({ contentType: "application/json", body: JSON.stringify({ version: 8, sources: {}, layers: [] }) }),
  );
  const sitesResponse = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith("/api/sites.geojson"),
  );
  await page.goto("/");
  const response = await sitesResponse;
  expect(response.ok()).toBeTruthy();
  await expect(page.getByRole("region", { name: "Seagrass sites interactive map" })).toBeVisible();
  return response.json();
}

async function signIn(page: Page, role: keyof typeof accounts) {
  await page.getByRole("button", { name: "Sign in", exact: true }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Email").fill(accounts[role].email);
  await dialog.getByLabel("Password").fill(accounts[role].password);
  const login = page.waitForResponse((response) =>
    new URL(response.url()).pathname === "/api/auth/login" && response.request().method() === "POST",
  );
  const identity = page.waitForResponse((response) => new URL(response.url()).pathname.endsWith("/api/auth/me"));
  await dialog.getByRole("button", { name: "Sign in", exact: true }).click();
  expect((await identity).ok()).toBeTruthy();
  const body = await (await login).json();
  expect(body.access_token).toBeTruthy();
  return body.access_token as string;
}

function pointToSegmentMeters(point: Position, start: Position, end: Position) {
  const latitudeScale = 111_195;
  const longitudeScale = latitudeScale * Math.cos((point[1] * Math.PI) / 180);
  const p = [point[0] * longitudeScale, point[1] * latitudeScale];
  const a = [start[0] * longitudeScale, start[1] * latitudeScale];
  const b = [end[0] * longitudeScale, end[1] * latitudeScale];
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

function isInsideRing(point: Position, ring: Position[]) {
  let inside = false;
  for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index++) {
    const [x, y] = ring[index];
    const [px, py] = ring[previous];
    if ((y > point[1]) !== (py > point[1]) && point[0] < ((px - x) * (point[1] - y)) / (py - y) + x) {
      inside = !inside;
    }
  }
  return inside;
}

function ringDistanceMeters(point: Position, ring: Position[]) {
  return Math.min(...ring.slice(0, -1).map((start, index) => pointToSegmentMeters(point, start, ring[index + 1])));
}

function addSurveyHole(
  geometry: BoundaryGeometry,
  survey: { lon: number; lat: number },
  radiusMeters: number,
): BoundaryGeometry | null {
  const point: Position = [survey.lon, survey.lat];
  const polygonParts = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  const partIndex = polygonParts.findIndex((rings) =>
    isInsideRing(point, rings[0]) &&
    !rings.slice(1).some((hole) => isInsideRing(point, hole)) &&
    ringDistanceMeters(point, rings[0]) >= radiusMeters + 2,
  );
  if (partIndex === -1) return null;
  const latitudeRadians = (survey.lat * Math.PI) / 180;
  const angularRadius = radiusMeters / 6_371_008.8;
  const deltaLat = (angularRadius * 180) / Math.PI;
  const deltaLon = (Math.asin(Math.sin(angularRadius) / Math.cos(latitudeRadians)) * 180) / Math.PI;
  const hole: Position[] = [
    [survey.lon - deltaLon, survey.lat - deltaLat],
    [survey.lon - deltaLon, survey.lat + deltaLat],
    [survey.lon + deltaLon, survey.lat + deltaLat],
    [survey.lon + deltaLon, survey.lat - deltaLat],
    [survey.lon - deltaLon, survey.lat - deltaLat],
  ];
  const coordinates = polygonParts.map((rings, index) => index === partIndex ? [...rings, hole] : rings);
  return geometry.type === "Polygon"
    ? { type: "Polygon", coordinates: coordinates[0] }
    : { type: "MultiPolygon", coordinates };
}

test("boundary writes preserve Site versions and linked Survey distance in isolated PostGIS", async ({ page }) => {
  test.setTimeout(90_000);
  const sites = await openWorkspace(page);
  const token = await signIn(page, "admin");
  let selected: { properties: { code: string; version: number }; geometry: BoundaryGeometry } | null = null;
  let history: { lon: number; lat: number }[] = [];
  let selectedDetailUrl: URL | null = null;
  let targetSurvey: { lon: number; lat: number } | null = null;
  for (const feature of sites.features) {
    if (feature.geometry.type !== "Polygon" && feature.geometry.type !== "MultiPolygon") continue;
    const url = new URL(`/api/sites/${encodeURIComponent(feature.properties.code)}`, page.url());
    const response = await page.request.get(url.toString());
    if (!response.ok()) continue;
    const detail = await response.json();
    const historyResponse = await page.request.get(
      new URL(`${url.pathname}/surveys?page=1&pageSize=100`, page.url()).toString(),
      { headers: { Authorization: `Bearer ${token}` } },
    );
    if (!historyResponse.ok()) continue;
    const surveys = (await historyResponse.json()).items as { lon: number; lat: number }[];
    const safe = surveys.find((survey) => addSurveyHole(detail.geometry, survey, 51.5) !== null);
    if (safe) {
      selected = detail;
      history = surveys;
      selectedDetailUrl = url;
      targetSurvey = safe;
      break;
    }
  }
  expect(selected, "the isolated seed must include a linked Survey at least 50 meters inside a Polygon part").toBeTruthy();
  expect(history.length).toBeGreaterThan(0);
  const code = selected!.properties.code;
  const detailUrl = selectedDetailUrl!;

  const table = page.getByRole("table", { name: "Active sites in map view" });
  await page.getByRole("searchbox", { name: "Search sites" }).fill(code);
  await table.getByRole("button", { name: new RegExp(`Select site ${code}`) }).click();
  const detail = page.getByRole("region", { name: "Site detail" });
  await detail.getByRole("button", { name: "Edit boundary" }).click();
  await expect(detail.getByRole("heading", { name: "Edit Site boundary" })).toBeVisible();
  await expect(detail.getByRole("button", { name: "Save boundary" })).toBeDisabled();
  const editor = detail.getByRole("region", { name: "Edit Site boundary" });
  await editor.getByLabel("Boundary coordinates (GeoJSON)").fill("{");
  await expect(editor.getByRole("alert")).toContainText("valid Polygon or MultiPolygon GeoJSON");
  await expect(editor.getByRole("button", { name: "Save boundary" })).toBeDisabled();
  const keyboardDraft = structuredClone(selected!.geometry);
  const firstRing = keyboardDraft.type === "Polygon"
    ? keyboardDraft.coordinates[0]
    : keyboardDraft.coordinates[0][0];
  const changed = [firstRing[0][0] + 0.0001, firstRing[0][1]] as Position;
  firstRing[0] = changed;
  firstRing[firstRing.length - 1] = changed;
  await editor.getByLabel("Boundary coordinates (GeoJSON)").fill(JSON.stringify(keyboardDraft));
  await expect(editor.getByRole("button", { name: "Save boundary" })).toBeEnabled();
  page.once("dialog", (dialog) => dialog.accept());
  await editor.getByRole("button", { name: "Cancel" }).click();
  expect((await page.request.get(detailUrl.toString()).then((response) => response.json())).geometry)
    .toEqual(selected!.geometry);
  const withinLimit = addSurveyHole(selected!.geometry, targetSurvey!, 50)!;
  const saveAtLimit = await page.request.patch(detailUrl.toString(), {
    headers: { Authorization: `Bearer ${token}` },
    data: { geometry: withinLimit, version: selected!.properties.version },
  });
  expect(saveAtLimit.ok(), await saveAtLimit.text()).toBeTruthy();
  const saved = await saveAtLimit.json();
  expect(saved.geometry).toEqual(withinLimit);
  expect(saved.properties.version).toBe(selected!.properties.version + 1);

  const staleWrite = await page.request.patch(detailUrl.toString(), {
    headers: { Authorization: `Bearer ${token}` },
    data: { geometry: selected!.geometry, version: selected!.properties.version },
  });
  expect(staleWrite.status()).toBe(409);
  expect((await staleWrite.json()).error.code).toBe("VERSION_CONFLICT");

  const beyondLimit = addSurveyHole(selected!.geometry, targetSurvey!, 51.5)!;
  const rejected = await page.request.patch(detailUrl.toString(), {
    headers: { Authorization: `Bearer ${token}` },
    data: { geometry: beyondLimit, version: saved.properties.version },
  });
  expect(rejected.ok()).toBeFalsy();
  expect((await rejected.json()).error.code).toBe("SURVEYS_OUTSIDE");

  const persistedResponse = await page.request.get(detailUrl.toString());
  expect((await persistedResponse.json()).geometry).toEqual(withinLimit);
});

test("viewer can inspect a Site but cannot enter boundary editing", async ({ page }) => {
  const sites = await openWorkspace(page);
  await signIn(page, "viewer");
  const code = sites.features[0].properties.code as string;
  await page.getByRole("searchbox", { name: "Search sites" }).fill(code);
  const table = page.getByRole("table", { name: "Active sites in map view" });
  await table.getByRole("button", { name: new RegExp(`Select site ${code}`) }).click();
  const detail = page.getByRole("region", { name: "Site detail" });
  await expect(detail.getByRole("heading", { name: sites.features[0].properties.name })).toBeVisible();
  await expect(detail.getByRole("button", { name: "Edit boundary" })).toHaveCount(0);
});
test("changing Sites cancels the stale boundary detail request", async ({ page }) => {
  const sites = await openWorkspace(page);
  await signIn(page, "admin");
  expect(sites.features.length).toBeGreaterThanOrEqual(2);
  const [staleSite, selectedSite] = sites.features;
  expect(staleSite.properties.code).not.toBe(selectedSite.properties.code);

  const table = page.getByRole("table", { name: "Active sites in map view" });
  const search = page.getByRole("searchbox", { name: "Search sites" });
  await search.fill(staleSite.properties.code);
  await table.getByRole("button", { name: new RegExp(`Select site ${staleSite.properties.code}`) }).click();
  const detail = page.getByRole("region", { name: "Site detail" });
  await detail.getByRole("button", { name: "Edit boundary" }).waitFor();

  const stalePath = new URL(`/api/sites/${encodeURIComponent(staleSite.properties.code)}`, page.url()).pathname;
  const staleResponseGate = Promise.withResolvers<void>();
  await page.route(`**${stalePath}`, async (route) => {
    await staleResponseGate.promise;
    try {
      await route.continue();
    } catch {
      // Query cancellation aborts this stale request after changing the selected Site.
    }
  });
  const staleRequestFailed = page.waitForEvent("requestfailed", (request) =>
    new URL(request.url()).pathname === stalePath,
  );

  await detail.getByRole("button", { name: "Edit boundary" }).click();
  await expect(detail.getByText("Loading the latest Site boundary…")).toBeVisible();
  await search.fill(selectedSite.properties.code);
  page.once("dialog", (dialog) => dialog.accept());
  await table.getByRole("button", { name: new RegExp(`Select site ${selectedSite.properties.code}`) }).click();
  await detail.getByRole("button", { name: "Edit boundary" }).click();
  const editor = detail.getByRole("region", { name: "Edit Site boundary" });
  await expect(editor.getByLabel("Boundary coordinates (GeoJSON)")).toHaveValue(
    JSON.stringify(selectedSite.geometry, null, 2),
  );

  staleResponseGate.resolve();
  await staleRequestFailed;
  await expect(editor.getByLabel("Boundary coordinates (GeoJSON)")).toHaveValue(
    JSON.stringify(selectedSite.geometry, null, 2),
  );
});
