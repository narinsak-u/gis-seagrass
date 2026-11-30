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

async function signIn(page: Page, role: Role): Promise<string> {
  await page.getByRole("button", { name: "Sign in", exact: true }).first().click();
  const dialog = page.getByRole("dialog");
  await fillCredentials(dialog, role);
  const loginResponse = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith("/api/auth/login"),
  );
  const identityResponse = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith("/api/auth/me"),
  );
  await dialog.getByRole("button", { name: "Sign in", exact: true }).click();
  const login = await loginResponse;
  expect(login.ok()).toBeTruthy();
  const { access_token: token } = await login.json();
  expect((await identityResponse).ok()).toBeTruthy();
  await expect(page.getByTestId("auth-identity")).toBeVisible();
  await expect(page.getByTestId("auth-role")).toHaveText(role);
  return token;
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
  await expect(page.getByRole("button", { name: "Create Site" })).toHaveCount(0);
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
  await expect(page.getByRole("button", { name: "Create Site" })).toHaveCount(0);
});
test("rename conflicts refresh visible detail without replacing the editor draft", async ({ page }) => {
  const collection = await openWorkspace(page);
  expect(collection.features.some((feature: { properties: { code: string } }) =>
    feature.properties.code === siteCode,
  )).toBeTruthy();
  const table = page.getByRole("table", { name: "Active sites in map view" });
  await page.getByRole("searchbox", { name: "Search sites" }).fill(siteCode);
  await table.getByRole("button", { name: new RegExp(`Select site ${siteCode}`) }).click();
  const token = await signIn(page, "admin");
  const detail = page.getByRole("region", { name: "Site detail" });
  const detailUrl = new URL(`/api/sites/${siteCode}`, page.url()).toString();
  const initial = await page.request.get(detailUrl).then((response) => response.json());

  await detail.getByRole("button", { name: "Edit Site" }).click();
  const draftName = "Unsubmitted local draft";
  await detail.getByRole("textbox", { name: "Site name" }).fill(draftName);
  const remoteName = `Remote update ${siteCode}`;
  const externalUpdate = await page.request.patch(detailUrl, {
    headers: { Authorization: `Bearer ${token}` },
    data: { version: initial.properties.version, name: remoteName },
  });
  expect(externalUpdate.ok(), await externalUpdate.text()).toBeTruthy();

  await detail.getByRole("button", { name: "Save name" }).click();
  await expect(detail.getByText(/Latest detail refreshed/)).toBeVisible();
  await expect(detail.getByRole("textbox", { name: "Site name" })).toHaveValue(draftName);
  await expect(detail.getByRole("heading", { name: remoteName })).toBeVisible();
});
test("Site-specific feedback clears when selection changes", async ({ page }) => {
  const collection = await openWorkspace(page);
  expect(collection.features.length).toBeGreaterThan(1);
  const [first, second] = collection.features;
  const firstCode = first.properties.code as string;
  const secondCode = second.properties.code as string;
  await signIn(page, "admin");
  const table = page.getByRole("table", { name: "Active sites in map view" });
  const search = page.getByRole("searchbox", { name: "Search sites" });
  await search.fill(firstCode);
  await table.getByRole("button", { name: new RegExp(`Select site ${firstCode}`) }).click();
  const detail = page.getByRole("region", { name: "Site detail" });
  await detail.getByRole("button", { name: "Edit Site" }).click();
  await detail.getByRole("textbox", { name: "Site name" }).fill(`Feedback test ${firstCode}`);
  await detail.getByRole("button", { name: "Save name" }).click();
  await expect(detail.getByText("Site name saved.", { exact: true })).toBeVisible();

  await search.fill(secondCode);
  await page.getByRole("button", { name: "Reset view" }).click();
  await table.getByRole("button", { name: new RegExp(`Select site ${secondCode}`) }).click();
  await expect(detail.getByText("Site name saved.", { exact: true })).toHaveCount(0);
  await page.route(`**/api/sites/${secondCode}`, (route) =>
    route.request().method() === "DELETE"
      ? route.fulfill({
          status: 409,
          contentType: "application/json",
          body: JSON.stringify({ error: { code: "SITE_HAS_SURVEYS", message: "Linked Surveys exist." } }),
        })
      : route.continue(),
  );
  page.once("dialog", (dialog) => dialog.accept());
  await detail.getByRole("button", { name: "Retire Site" }).click();
  await expect(detail.getByRole("alert")).toContainText("cannot be retired");

  await search.fill(firstCode);
  await page.getByRole("button", { name: "Reset view" }).click();
  await table.getByRole("button", { name: new RegExp(`Select site ${firstCode}`) }).click();
  await expect(detail.getByRole("alert")).toHaveCount(0);
});


test("admin creates a Polygon Site and the saved geometry is returned by the API", async ({ page }) => {
  test.setTimeout(90_000);
  const collection = await openWorkspace(page);
  const source = collection.features.find((feature: { geometry: { type: string } }) =>
    feature.geometry.type === "Polygon" || feature.geometry.type === "MultiPolygon",
  );
  expect(source).toBeTruthy();
  const ring = source.geometry.type === "Polygon"
    ? source.geometry.coordinates[0]
    : source.geometry.coordinates[0][0];
  const vertices = ring.map(([longitude, latitude]: [number, number]) =>
    `${longitude},${latitude}`,
  ).join("\n");

  await signIn(page, "admin");
  const createButton = page.getByRole("button", { name: "Create Site" });
  await createButton.click();
  const form = page.locator("#create-site-form");
  await expect(form.getByRole("heading", { name: "Create Site" })).toBeVisible();
  await form.getByRole("button", { name: "Start drawing polygon areas" }).click();
  const map = page.getByRole("region", { name: "Seagrass sites interactive map" });
  const bounds = await map.boundingBox();
  expect(bounds).not.toBeNull();
  for (const [x, y] of [[0.6, 0.4], [0.7, 0.4], [0.7, 0.5], [0.6, 0.5], [0.6, 0.4]]) {
    await map.click({ position: { x: bounds!.width * x, y: bounds!.height * y } });
  }
  await form.getByRole("button", { name: "Review polygon areas" }).click();
  await expect(form.getByRole("status")).toContainText("unsaved draft");
  await form.getByRole("button", { name: "Cancel / discard" }).click();
  await expect(form).toHaveCount(0);

  await createButton.click();
  await form.getByLabel("Site code").fill("DRAFT-DISCARD");
  await form.getByLabel("Site name").fill("Discarded draft");
  const coordinateInput = form.getByRole("textbox", { name: "Polygon coordinates" });
  await coordinateInput.fill(vertices);
  await form.getByRole("button", { name: "Review polygon areas" }).click();
  await form.getByRole("button", { name: "Cancel / discard" }).click();
  await createButton.click();
  await expect(form.getByRole("textbox", { name: "Polygon coordinates" })).toHaveValue("");
  await form.getByRole("button", { name: "Cancel / discard" }).click();

  await createButton.click();
  const code = `E2E-${Date.now()}`;
  await form.getByLabel("Site code").fill(code);
  await form.getByLabel("Site name").fill("Polygon creation check");
  await coordinateInput.fill(vertices);
  await form.getByRole("button", { name: "Review polygon areas" }).click();
  await expect(form.getByRole("status")).toContainText("unsaved draft");
  await coordinateInput.fill("invalid coordinates");
  await expect(form.getByRole("button", { name: "Confirm and save Site" })).toHaveCount(0);
  await expect(form.getByRole("button", { name: "Review polygon areas" })).toBeVisible();
  await coordinateInput.fill(vertices);
  await form.getByRole("button", { name: "Review polygon areas" }).click();
  const createdResponse = page.waitForResponse((response) =>
    new URL(response.url()).pathname === "/api/sites" &&
    response.request().method() === "POST",
  );
  await form.getByRole("button", { name: "Confirm and save Site" }).click();
  const saved = await createdResponse;
  const requestBody = saved.request().postDataJSON();
  expect(requestBody.geometry.type).toBe("Polygon");
  expect(saved.ok()).toBeTruthy();
  const created = await saved.json();
  expect(created.geometry.type).toBe("MultiPolygon");
  expect(created.properties).toMatchObject({
    code,
    name: "Polygon creation check",
  });
  expect(created.properties.province_code).toBeTruthy();
  expect(created.properties.area_rai).toBeGreaterThan(0);

  const persistedResponse = await page.request.get(new URL(
    `/api/sites/${encodeURIComponent(code)}`,
    page.url(),
  ).toString());
  expect(persistedResponse.ok()).toBeTruthy();
  const persisted = await persistedResponse.json();
  expect(persisted.geometry).toEqual(created.geometry);

  const search = page.getByRole("searchbox", { name: "Search sites" });
  const table = page.getByRole("table", { name: "Active sites in map view" });
  await search.fill(code);
  await table.getByRole("button", { name: new RegExp(`Select site ${code}`) }).click();
  const detail = page.getByRole("region", { name: "Site detail" });
  await detail.getByRole("button", { name: "Edit boundary" }).click();
  const editor = detail.getByRole("region", { name: "Edit Site boundary" });
  const keyboardGeometry = structuredClone(persisted.geometry);
  const parts = keyboardGeometry.type === "Polygon"
    ? [keyboardGeometry.coordinates]
    : keyboardGeometry.coordinates;
  for (const polygon of parts) {
    for (const ring of polygon) {
      for (const position of ring) position[0] += 0.000001;
    }
  }
  await editor.getByLabel("Boundary coordinates (GeoJSON)").fill(JSON.stringify(keyboardGeometry));
  const keyboardSave = page.waitForResponse((response) =>
    new URL(response.url()).pathname === `/api/sites/${code}` &&
    response.request().method() === "PATCH",
  );
  page.once("dialog", (dialog) => dialog.accept());
  await editor.getByRole("button", { name: "Save boundary" }).click();
  const keyboardSaved = await keyboardSave;
  expect(keyboardSaved.ok(), await keyboardSaved.text()).toBeTruthy();
  const afterKeyboardSave = await page.request.get(new URL(
    `/api/sites/${encodeURIComponent(code)}`,
    page.url(),
  ).toString());
  expect((await afterKeyboardSave.json()).geometry).toEqual(keyboardGeometry);
  expect(persisted.properties.code).toBe(code);
  await createButton.click();
  await form.getByLabel("Site code").fill(code);
  await form.getByLabel("Site name").fill("Must remain unchanged");
  await form.getByRole("textbox", { name: "Polygon coordinates" }).fill(vertices);
  await form.getByRole("button", { name: "Review polygon areas" }).click();
  const rejectedResponse = page.waitForResponse((response) =>
    new URL(response.url()).pathname === "/api/sites" &&
    response.request().method() === "POST",
  );
  await form.getByRole("button", { name: "Confirm and save Site" }).click();
  expect((await rejectedResponse).ok()).toBe(false);
  await expect(form.getByRole("alert")).toBeVisible();
  const unchangedResponse = await page.request.get(new URL(
    `/api/sites/${encodeURIComponent(code)}`,
    page.url(),
  ).toString());
  const unchanged = await unchangedResponse.json();
  expect(unchanged.properties.name).toBe("Polygon creation check");
  expect(unchanged.geometry).toEqual(keyboardGeometry);
});
