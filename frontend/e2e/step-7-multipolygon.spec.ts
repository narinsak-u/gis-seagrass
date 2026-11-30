import { expect, test } from "@playwright/test";

const admin = {
  email: process.env.E2E_ADMIN_EMAIL!,
  password: process.env.E2E_ADMIN_PASSWORD!,
};

test("admin creates and reloads a disjoint MultiPolygon Site", async ({ page }) => {
  test.setTimeout(90_000);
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
  const sites = await (await sitesResponse).json();
  const source = sites.features.find((feature: { geometry: { type: string; coordinates: unknown[] } }) =>
    feature.geometry.type === "MultiPolygon" && feature.geometry.coordinates.length >= 2,
  );
  expect(source).toBeTruthy();
  const coordinates = source.geometry.coordinates.slice(0, 2).map((polygon: number[][][]) =>
    polygon[0].map(([longitude, latitude]) => `${longitude},${latitude}`).join("\n"),
  ).join("\n\n");

  await page.getByRole("button", { name: "Sign in", exact: true }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Email").fill(admin.email);
  await dialog.getByLabel("Password").fill(admin.password);
  const identityResponse = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith("/api/auth/me"),
  );
  await dialog.getByRole("button", { name: "Sign in", exact: true }).click();
  expect((await identityResponse).ok()).toBeTruthy();
  await expect(page.getByTestId("auth-role")).toHaveText("admin");

  const create = page.getByRole("button", { name: "Create Site" });
  await create.click();
  const form = page.locator("#create-site-form");
  const code = `MULTI-${Date.now()}`;
  await form.getByLabel("Site code").fill(code);
  await form.getByLabel("Site name").fill("Disjoint Site areas");
  await form.getByRole("button", { name: "Start drawing polygon areas" }).click();
  const map = page.getByRole("region", { name: "Seagrass sites interactive map" });
  const bounds = await map.boundingBox();
  expect(bounds).not.toBeNull();
  for (const [x, y] of [
    [0.55, 0.4], [0.62, 0.4], [0.62, 0.47], [0.55, 0.47], [0.55, 0.4],
    [0.72, 0.62], [0.79, 0.62], [0.79, 0.69], [0.72, 0.69], [0.72, 0.62],
  ]) {
    await map.click({ position: { x: bounds!.width * x, y: bounds!.height * y } });
  }
  await form.getByRole("button", { name: "Review polygon areas" }).click();
  await expect(form.getByRole("status")).toContainText("2 polygon areas");
  await form.getByRole("button", { name: "Discard areas" }).click();

  await form.getByLabel("Site code").fill(code);
  const coordinateInput = form.getByRole("textbox", { name: "Polygon coordinates" });
  await coordinateInput.fill(coordinates);
  await form.getByRole("button", { name: "Review polygon areas" }).click();
  await expect(form.getByRole("status")).toContainText("2 polygon areas");

  const createdResponse = page.waitForResponse((response) =>
    new URL(response.url()).pathname === "/api/sites" && response.request().method() === "POST",
  );
  await form.getByRole("button", { name: "Confirm and save Site" }).click();
  const response = await createdResponse;
  expect(response.ok()).toBeTruthy();
  expect(response.request().postDataJSON().geometry.type).toBe("MultiPolygon");
  expect(response.request().postDataJSON().geometry.coordinates).toHaveLength(2);
  const created = await response.json();
  expect(created.geometry.type).toBe("MultiPolygon");
  expect(created.geometry.coordinates).toHaveLength(2);
  expect(created.properties).toMatchObject({ code, name: "Disjoint Site areas" });
  expect(created.properties.province_code).toBeTruthy();
  expect(created.properties.area_rai).toBeGreaterThan(0);

  const persistedResponse = await page.request.get(new URL(
    `/api/sites/${encodeURIComponent(code)}`,
    page.url(),
  ).toString());
  expect(persistedResponse.ok()).toBeTruthy();
  const persisted = await persistedResponse.json();
  expect(persisted.geometry).toEqual(created.geometry);
  expect(persisted.properties).toMatchObject({
    code,
    name: "Disjoint Site areas",
    province_code: created.properties.province_code,
    area_rai: created.properties.area_rai,
  });

  await create.click();
  await form.getByLabel("Site code").fill(code);
  await form.getByLabel("Site name").fill("Must remain unchanged");
  await coordinateInput.fill(coordinates);
  await form.getByRole("button", { name: "Review polygon areas" }).click();
  const duplicateResponse = page.waitForResponse((candidate) =>
    new URL(candidate.url()).pathname === "/api/sites" && candidate.request().method() === "POST",
  );
  await form.getByRole("button", { name: "Confirm and save Site" }).click();
  const duplicate = await duplicateResponse;
  expect(duplicate.ok()).toBe(false);
  expect((await duplicate.json()).error.code).toBe("DUPLICATE_CODE");
  await expect(form.getByRole("alert")).toBeVisible();
  const unchangedResponse = await page.request.get(new URL(
    `/api/sites/${encodeURIComponent(code)}`,
    page.url(),
  ).toString());
  expect((await unchangedResponse.json()).geometry).toEqual(persisted.geometry);

  await form.getByRole("button", { name: "Cancel / discard" }).click();
  await create.click();
  await form.getByRole("button", { name: "Review polygon areas" }).click();
  await expect(form.getByRole("alert")).toBeVisible();
  await expect(form.getByRole("button", { name: "Confirm and save Site" })).toHaveCount(0);
  await form.getByLabel("Site code").fill(`OUTSIDE-${Date.now()}`);
  await form.getByLabel("Site name").fill("Outside coverage");
  await coordinateInput.fill("0,0\n0.01,0\n0.01,0.01\n0,0.01\n0,0\n\n0.02,0.02\n0.03,0.02\n0.03,0.03\n0.02,0.03\n0.02,0.02");
  await form.getByRole("button", { name: "Review polygon areas" }).click();
  await expect(form.getByRole("status")).toContainText("2 polygon areas");
  const outsideResponse = page.waitForResponse((candidate) =>
    new URL(candidate.url()).pathname === "/api/sites" && candidate.request().method() === "POST",
  );
  await form.getByRole("button", { name: "Confirm and save Site" }).click();
  const outside = await outsideResponse;
  expect(outside.ok()).toBe(false);
  expect((await outside.json()).error.code).toBe("OUTSIDE_COVERAGE");
  await expect(form.getByRole("alert")).toBeVisible();
});
