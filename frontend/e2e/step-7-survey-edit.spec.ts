import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

const accounts = {
  viewer: { email: process.env.E2E_VIEWER_EMAIL!, password: process.env.E2E_VIEWER_PASSWORD! },
  editor: { email: process.env.E2E_EDITOR_EMAIL!, password: process.env.E2E_EDITOR_PASSWORD! },
  admin: { email: process.env.E2E_ADMIN_EMAIL!, password: process.env.E2E_ADMIN_PASSWORD! },
} as const;
const siteCode = "TRG-001";
const siteStatusLabels: Record<string, string> = {
  very_good: "Very good",
  good: "Good",
  fair: "Fair",
  poor: "Poor",
  no_data: "No data",
};

async function openWorkspace(page: Page) {
  await page.route("https://tiles.openfreemap.org/styles/liberty", (route) =>
    route.fulfill({ contentType: "application/json", body: JSON.stringify({ version: 8, sources: {}, layers: [] }) }),
  );
  const responsePromise = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith("/api/sites.geojson"),
  );
  await page.goto("/");
  const response = await responsePromise;
  expect(response.ok()).toBeTruthy();
  return response.json();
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

async function selectSite(page: Page) {
  await page.getByRole("searchbox", { name: "Search sites" }).fill(siteCode);
  await page.getByRole("button", { name: new RegExp(`Select site ${siteCode}`) }).click();
  const history = page.getByTestId("survey-history-section");
  await expect(history.getByRole("list", { name: `Survey history for ${siteCode}` })).toBeVisible({ timeout: 15_000 });
  return history;
}

async function apiToken(request: APIRequestContext) {
  const response = await request.post("/api/auth/login", { data: accounts.admin });
  expect(response.status()).toBe(200);
  return (await response.json()).access_token as string;
}

async function fetchHistory(request: APIRequestContext, token: string) {
  const response = await request.get(`/api/sites/${siteCode}/surveys?page=1&pageSize=10`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(response.ok()).toBeTruthy();
  return response.json();
}

function todayInThailand() {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date());
  const year = parts.find((value) => value.type === "year")?.value ?? "";
  const month = parts.find((value) => value.type === "month")?.value ?? "";
  const day = parts.find((value) => value.type === "day")?.value ?? "";
  return `${year}-${month}-${day}`;
}

function mercatorY(latitude: number) {
  const radians = (latitude * Math.PI) / 180;
  return Math.log(Math.tan(Math.PI / 4 + radians / 2));
}

async function pointCanvasPosition(page: Page, bbox: number[], lon: number, lat: number) {
  const canvas = page.getByRole("region", { name: "Seagrass sites interactive map" }).locator("canvas");
  const rect = await canvas.boundingBox();
  expect(rect).not.toBeNull();
  const [west, south, east, north] = bbox;
  const x = rect!.x + ((lon - west) / (east - west)) * rect!.width;
  const y = rect!.y + ((mercatorY(lat) - mercatorY(north)) / (mercatorY(south) - mercatorY(north))) * rect!.height;
  return { x, y };
}

test("only admins edit loaded Survey history and saved edits refresh history, status, and map points", async ({ page, request }) => {
  let viewportBbox: number[] | null = null;
  page.on("response", (response) => {
    const url = new URL(response.url());
    const bbox = url.searchParams.get("bbox");
    if (url.pathname.endsWith("/api/sites.geojson") && bbox) {
      const bounds = bbox.split(",").map(Number);
      if (bounds.length === 4 && bounds.every(Number.isFinite)) viewportBbox = bounds;
    }
  });
  test.setTimeout(90_000);
  const token = await apiToken(request);
  const initialHistory = await fetchHistory(request, token);
  const original = initialHistory.items[0];
  expect(original).toBeTruthy();
  const restored = {
    lon: original.lon,
    lat: original.lat,
    surveyed_on: original.surveyed_on,
    cover_percent: original.cover_percent,
    species: original.species,
    note: original.note,
  };

  try {
    await openWorkspace(page);
    await signIn(page, "viewer");
    const history = await selectSite(page);
    const row = history.locator(`li[data-survey-id="${original.id}"]`);
    await expect(row).toBeVisible();
    await expect(row.getByRole("button", { name: /Edit survey/ })).toHaveCount(0);
    await page.getByRole("button", { name: "Sign out" }).click();

    await signIn(page, "editor");
    await expect(history.getByRole("list", { name: `Survey history for ${siteCode}` })).toBeVisible();
    await expect(row.getByRole("button", { name: /Edit survey/ })).toHaveCount(0);
    await page.getByRole("button", { name: "Sign out" }).click();

    await signIn(page, "admin");
    await expect(row.getByRole("button", { name: `Edit survey ${original.survey_ref ?? original.id}` })).toBeVisible();
    await row.getByRole("button", { name: `Edit survey ${original.survey_ref ?? original.id}` }).click();
    const form = row.getByRole("form", { name: `Edit survey ${original.survey_ref ?? original.id}` });
    const speciesInput = form.getByLabel("Species codes (comma-separated; leave empty for none)");
    const longitude = form.getByLabel("Longitude");
    const latitude = form.getByLabel("Latitude");
    const date = todayInThailand();
    const newLon = Number((original.lon + 0.001).toFixed(6));
    const newLat = Number((original.lat + 0.0008).toFixed(6));

    await speciesInput.fill(`NO-SUCH-SPECIES-${Date.now()}`);
    const unknownSpeciesResponse = page.waitForResponse((response) =>
      new URL(response.url()).pathname === `/api/surveys/${original.id}` && response.request().method() === "PATCH",
    );
    await form.getByRole("button", { name: "Save changes" }).click();
    expect((await unknownSpeciesResponse).status()).toBeGreaterThanOrEqual(400);
    await expect(form.getByRole("alert")).toBeVisible();
    expect((await fetchHistory(request, token)).items.find((item: { id: string }) => item.id === original.id)).toMatchObject(restored);

    await speciesInput.fill(original.species.join(", "));
    await longitude.fill("100");
    await latitude.fill("10");
    const outsideResponse = page.waitForResponse((response) =>
      new URL(response.url()).pathname === `/api/surveys/${original.id}` && response.request().method() === "PATCH",
    );
    await form.getByRole("button", { name: "Save changes" }).click();
    expect((await outsideResponse).status()).toBeGreaterThanOrEqual(400);
    await expect(form.getByRole("alert")).toBeVisible();
    expect((await fetchHistory(request, token)).items.find((item: { id: string }) => item.id === original.id)).toMatchObject(restored);

    await form.getByLabel("Survey date").fill(date);
    await form.getByLabel("Cover percent").fill("100");
    await speciesInput.fill("");
    await form.getByLabel("Note").fill("");
    await longitude.fill(String(newLon));
    await latitude.fill(String(newLat));
    const cameraBbox = viewportBbox;
    expect(cameraBbox).toBeTruthy();
    const viewportRefresh = page.waitForResponse((response) =>
      response.request().method() === "GET" && new URL(response.url()).pathname.endsWith("/api/sites.geojson"),
    );
    const mutation = page.waitForResponse((response) =>
      new URL(response.url()).pathname === `/api/surveys/${original.id}` && response.request().method() === "PATCH",
    );
    await form.getByRole("button", { name: "Save changes" }).click();
    const savedResponse = await mutation;
    expect(savedResponse.status()).toBe(200);
    const refreshedViewport = await viewportRefresh;
    expect(refreshedViewport.ok()).toBeTruthy();
    expect(new URL(refreshedViewport.url()).searchParams.get("bbox")?.split(",").map(Number)).toEqual(cameraBbox);
    const patch = savedResponse.request().postDataJSON();
    expect(patch).toMatchObject({
      lon: newLon,
      lat: newLat,
      cover_percent: 100,
    });
    await expect(page.getByRole("searchbox", { name: "Search sites" })).toHaveValue(siteCode);
    await expect(
      page.getByRole("table", { name: "Active sites in map view" })
        .getByRole("row")
        .filter({ hasText: siteCode }),
    ).toHaveAttribute("aria-current", "true");
    if (original.species.length === 0) expect(patch).not.toHaveProperty("species");
    else expect(patch.species).toEqual([]);
    if (original.note === null) expect(patch).not.toHaveProperty("note");
    else expect(patch.note).toBeNull();
    const saved = await savedResponse.json();
    expect(siteStatusLabels[saved.siteStatus]).toBeTruthy();

    await expect(form).toHaveCount(0);
    await expect(row.getByText(`${date}`, { exact: true })).toBeVisible();
    await expect(row.getByText("100% cover", { exact: false })).toBeVisible();
    await expect(row.getByText(`${newLon.toFixed(4)}, ${newLat.toFixed(4)}`)).toBeVisible();
    await expect.poll(() => viewportBbox).not.toBeNull();
    const point = await pointCanvasPosition(page, viewportBbox!, newLon, newLat);
    await page.mouse.click(point.x, point.y);
    await expect(page.getByText(`${date} · 100% cover`, { exact: true })).toBeVisible();
    await expect(page.getByRole("region", { name: "Map workspace" }).getByText(`${newLon.toFixed(4)}, ${newLat.toFixed(4)}`, { exact: true })).toBeVisible();
    await expect(page.getByRole("region", { name: "Site detail" }).getByText(siteStatusLabels[saved.siteStatus], { exact: true })).toBeVisible();
    const pointLegend = page.getByRole("complementary", { name: "Site status legend" }).locator('[data-layer="survey-point"]');
    await expect(pointLegend).toContainText("plotted");
    const persisted = (await fetchHistory(request, token)).items.find((item: { id: string }) => item.id === original.id);
    expect(persisted).toMatchObject({
      lon: newLon,
      lat: newLat,
      surveyed_on: date,
      cover_percent: 100,
      species: [],
      note: null,
    });
  } finally {
    const restoreResponse = await request.patch(`/api/surveys/${original.id}`, {
      headers: { Authorization: `Bearer ${token}` },
      data: restored,
    });
    expect(restoreResponse.ok()).toBeTruthy();
  }
});
