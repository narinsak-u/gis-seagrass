import fs from "node:fs/promises";
import { expect, test, type Download, type Locator, type Page } from "@playwright/test";
import { apiToken, signIn } from "./auth-helper";

const SITE_CODE = "TRG-001";
const EXPECTED_SITES_CSV_HEADER = "code,name,province_code,area_rai,version,siteStatus";
const EXPECTED_SURVEYS_CSV_HEADER =
  "site_code,survey_id,surveyed_on,cover_percent,lon,lat,species";
const CANONICAL_STATUS_LABELS = ["Very good", "Good", "Fair", "Poor", "No data"] as const;

function stubMapTiles(page: Page) {
  return page.route("https://tiles.openfreemap.org/styles/liberty", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ version: 8, sources: {}, layers: [] }),
    }),
  );
}

async function openMapWorkspace(page: Page) {
  await stubMapTiles(page);
  const sitesResponse = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith("/api/sites.geojson"),
  );
  await page.goto("/");
  expect((await sitesResponse).ok()).toBeTruthy();
  await expect(page.getByRole("region", { name: "Seagrass sites interactive map" })).toBeVisible();
}

function thailandToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
}

async function readDownloadedText(download: Download): Promise<{ buffer: Buffer; text: string }> {
  const filePath = await download.path();
  expect(filePath).toBeTruthy();
  const buffer = await fs.readFile(filePath!);
  return { buffer, text: buffer.toString("utf8") };
}

function parseCsvLines(text: string): string[][] {
  const withoutBom = text.startsWith("\uFEFF") ? text.slice(1) : text;
  return withoutBom
    .split("\r\n")
    .filter((line) => line.length > 0)
    .map((line) => {
      const cells: string[] = [];
      let current = "";
      let inQuotes = false;
      for (let i = 0; i < line.length; i += 1) {
        const ch = line[i]!;
        if (inQuotes) {
          if (ch === '"' && line[i + 1] === '"') {
            current += '"';
            i += 1;
          } else if (ch === '"') {
            inQuotes = false;
          } else {
            current += ch;
          }
        } else if (ch === '"') {
          inQuotes = true;
        } else if (ch === ",") {
          cells.push(current);
          current = "";
        } else {
          current += ch;
        }
      }
      cells.push(current);
      return cells;
    });
}

test("dashboard loads through gateway with summary, statuses, provinces, trends, URL filters, and error/empty states", async ({
  page,
}) => {
  await openMapWorkspace(page);

  const summaryPromise = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/api/dashboard/summary" &&
      response.request().method() === "GET",
  );
  const provincesPromise = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/api/dashboard/provinces" &&
      !new URL(response.url()).searchParams.has("province") &&
      response.request().method() === "GET",
  );

  await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Dashboard" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole("heading", { name: "Analytics Dashboard", level: 1 })).toBeVisible();

  const summaryResponse = await summaryPromise;
  const provincesResponse = await provincesPromise;
  expect(summaryResponse.ok()).toBeTruthy();
  expect(provincesResponse.ok()).toBeTruthy();
  const initialSummary = (await summaryResponse.json()) as {
    activeSites: number;
    totalAreaRai: number;
    surveyCount: number;
    surveyPeriod: { from: string; to: string };
  };
  const allProvinces = (await provincesResponse.json()) as {
    provinces: Array<{ code: string; nameTh: string; activeSites: number; totalAreaRai: number }>;
  };

  // Summary cards explicitly distinguish Sum of Site areas and date-filtered Surveys
  const summarySection = page.getByRole("region", { name: "Monitoring overview" });
  await expect(summarySection.getByRole("heading", { name: "Active Sites" })).toBeVisible();
  await expect(summarySection.getByRole("heading", { name: "Sum of Site areas" })).toBeVisible();
  await expect(summarySection.getByText("Sum of stored Site areas (Sites may overlap)")).toBeVisible();
  await expect(summarySection.getByRole("heading", { name: "Surveys in period" })).toBeVisible();
  await expect(
    summarySection.getByText(
      `Survey period: ${initialSummary.surveyPeriod.from} to ${initialSummary.surveyPeriod.to}`,
    ),
  ).toBeVisible();

  // All 5 canonical Site status buckets
  const statusSection = page.getByRole("region", { name: "Current Site status" });
  await expect(statusSection.getByRole("img", { name: /Current Site status distribution/ })).toBeVisible();
  for (const label of CANONICAL_STATUS_LABELS) {
    await expect(statusSection.getByRole("cell", { name: label, exact: true })).toBeVisible();
  }

  // Province breakdown lists all reference Provinces in code ASC order
  const provinceSection = page.getByRole("region", { name: "Province breakdown" });
  expect(allProvinces.provinces.length).toBeGreaterThanOrEqual(3);
  const provinceRows = provinceSection.locator("tbody tr");
  await expect(provinceRows).toHaveCount(allProvinces.provinces.length);
  for (let i = 0; i < allProvinces.provinces.length; i += 1) {
    const row = provinceRows.nth(i);
    await expect(row.locator("td").first()).toHaveText(allProvinces.provinces[i]!.code);
  }

  // Monthly cover trend chart + table
  const trendSection = page.getByRole("region", { name: "Monthly cover trend" });
  await expect(trendSection.getByRole("img", { name: /Monthly cover trend/ })).toBeVisible();
  const trendTable = trendSection.getByRole("table");
  await expect(trendTable.getByRole("columnheader", { name: "Month" })).toBeVisible();
  await expect(trendTable.getByRole("columnheader", { name: "Mean cover (%)" })).toBeVisible();
  await expect(trendTable.getByRole("columnheader", { name: "Samples" })).toBeVisible();

  // Apply Province + date-range filters and verify URL sync + persistence across reload
  const filteredSummaryPromise = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return (
      url.pathname === "/api/dashboard/summary" &&
      url.searchParams.get("province") === "82" &&
      url.searchParams.get("from") === "2026-01-01" &&
      url.searchParams.get("to") === "2026-10-31"
    );
  });

  await page.getByLabel("Province", { exact: true }).selectOption("82");
  await expect(page).toHaveURL(/\/dashboard\?province=82$/);
  await page.getByLabel("Survey date from").fill("2026-01-01");
  await page.getByLabel("Survey date to").fill("2026-10-31");
  await page.getByRole("button", { name: "Apply filters" }).click();

  await expect(page).toHaveURL(/\/dashboard\?province=82&from=2026-01-01&to=2026-10-31$/);
  const filteredSummaryResponse = await filteredSummaryPromise;
  expect(filteredSummaryResponse.ok()).toBeTruthy();
  const filteredSummary = (await filteredSummaryResponse.json()) as {
    activeSites: number;
    surveyCount: number;
  };
  expect(filteredSummary.activeSites).toBeLessThan(initialSummary.activeSites);
  await expect(provinceRows).toHaveCount(1);
  await expect(provinceRows.first().locator("td").first()).toHaveText("82");

  await page.reload();
  await expect(page).toHaveURL(/\/dashboard\?province=82&from=2026-01-01&to=2026-10-31$/);
  await expect(page.getByLabel("Province", { exact: true })).toHaveValue("82");
  await expect(page.getByLabel("Survey date from")).toHaveValue("2026-01-01");
  await expect(page.getByLabel("Survey date to")).toHaveValue("2026-10-31");
  await expect(provinceRows).toHaveCount(1);

  // Half-specified date range shows validation error
  await page.getByLabel("Survey date to").fill("");
  await page.getByRole("button", { name: "Apply filters" }).click();
  await expect(page.getByRole("region", { name: "Dashboard filters" }).getByRole("alert")).toContainText(
    "Provide both From and To dates to filter by survey period.",
  );

  // Invalid reversed date range in URL shows validation error cleanly
  await page.goto("/dashboard?from=2026-05-01&to=2026-01-01");
  await expect(page.getByRole("region", { name: "Dashboard filters" }).getByRole("alert")).toContainText(
    "Start date (From) must be on or before end date (To).",
  );
  await expect(page.getByText(/Fix or reset the invalid URL filters above/)).toBeVisible();

  // Unknown 2-digit province shows zeroed state cleanly
  await page.goto("/dashboard?province=99");
  await expect(statusSection.getByText("No active Sites match the selected Province filter.")).toBeVisible();
  await expect(provinceSection.getByText("No provinces match the active filter.")).toBeVisible();
  await expect(trendSection.getByText(/No surveys recorded in .* for the active Province filter\./)).toBeVisible();
});

async function tabUntilFocused(page: Page, locator: Locator, maxTabs = 8): Promise<void> {
  for (let step = 0; step < maxTabs; step += 1) {
    await page.keyboard.press("Tab");
    if (await locator.evaluate((el) => el === document.activeElement)) {
      return;
    }
  }
  await expect(locator).toBeFocused();
}

test("375px dashboard layout has no horizontal overflow and supports keyboard navigation", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { name: "Analytics Dashboard", level: 1 })).toBeVisible();
  await expect(page.getByRole("region", { name: "Monitoring overview" })).toBeVisible();

  const hasOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  expect(hasOverflow).toBe(false);

  // Keyboard navigation across filter controls and primary Map link (date inputs have internal segments in Chromium)
  const provinceSelect = page.getByLabel("Province", { exact: true });
  await provinceSelect.focus();
  await expect(provinceSelect).toBeFocused();
  await tabUntilFocused(page, page.getByLabel("Survey date from"));
  await tabUntilFocused(page, page.getByLabel("Survey date to"));
  await tabUntilFocused(page, page.getByRole("button", { name: "Apply filters" }));

  const mapLink = page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Map" });
  await mapLink.focus();
  await expect(mapLink).toBeFocused();
  await stubMapTiles(page);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/$/);
});

test("anonymous exports, GeoJSON Province gating, 413 handling, and direct API export/date validation", async ({
  page,
  request,
}) => {
  await page.goto("/dashboard");
  const exportSection = page.getByTestId("export-actions");
  await expect(exportSection).toBeVisible();

  // GeoJSON is disabled until a Province is selected
  const geoJsonBtn = exportSection.getByRole("button", { name: "Sites GeoJSON" });
  await expect(geoJsonBtn).toBeDisabled();
  await expect(page.getByTestId("geojson-province-guidance")).toBeVisible();

  // Anonymous Sites CSV download succeeds with UTF-8 BOM, CRLF, and expected columns
  const sitesCsvDownloadPromise = page.waitForEvent("download");
  await exportSection.getByRole("button", { name: "Sites CSV" }).click();
  const sitesCsvDownload = await sitesCsvDownloadPromise;
  expect(sitesCsvDownload.suggestedFilename()).toBe("sites.csv");
  const sitesCsv = await readDownloadedText(sitesCsvDownload);
  expect(sitesCsv.buffer.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf]))).toBe(true);
  expect(sitesCsv.text).toContain("\r\n");
  const siteRows = parseCsvLines(sitesCsv.text);
  expect(siteRows[0]?.join(",")).toBe(EXPECTED_SITES_CSV_HEADER);
  expect(siteRows.length).toBeGreaterThan(1);
  expect(siteRows.some((row) => row[0] === SITE_CODE)).toBe(true);
  await expect(page.getByTestId("export-feedback")).toHaveText("Downloaded sites.csv.");

  // Selecting a Province enables Sites GeoJSON and downloads a valid FeatureCollection
  await page.getByLabel("Province", { exact: true }).selectOption("82");
  await expect(page).toHaveURL(/\/dashboard\?province=82$/);
  await expect(geoJsonBtn).toBeEnabled();

  const geoJsonDownloadPromise = page.waitForEvent("download");
  await geoJsonBtn.click();
  const geoJsonDownload = await geoJsonDownloadPromise;
  expect(geoJsonDownload.suggestedFilename()).toBe("sites-82.geojson");
  const geoJsonRaw = await readDownloadedText(geoJsonDownload);
  const collection = JSON.parse(geoJsonRaw.text) as {
    type: string;
    features: Array<{
      type: string;
      geometry: { type: string; coordinates: number[][][][] };
      properties: { code: string; province_code: string; area_rai: number; siteStatus: string };
    }>;
  };
  expect(collection.type).toBe("FeatureCollection");
  expect(collection.features.length).toBeGreaterThan(0);
  for (const feature of collection.features) {
    expect(feature.properties.province_code).toBe("82");
    const [lon, lat] = feature.geometry.coordinates[0]![0]![0]!;
    expect(lon).toBeGreaterThan(90);
    expect(lon).toBeLessThan(110);
    expect(lat).toBeGreaterThan(5);
    expect(lat).toBeLessThan(21);
  }

  // Anonymous Surveys CSV click prompts sign-in and does not trigger a download
  let downloadFired = false;
  const onDownload = () => {
    downloadFired = true;
  };
  page.on("download", onDownload);
  await exportSection.getByRole("button", { name: "Surveys CSV" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByTestId("export-feedback")).toContainText(
    "Sign in with a viewer, editor, or admin account to export Surveys CSV.",
  );
  expect(downloadFired).toBe(false);
  page.off("download", onDownload);
  await page.keyboard.press("Escape");

  // 413 EXPORT_LIMIT_EXCEEDED error blob is parsed cleanly into UI feedback
  await page.route("**/api/exports/sites.csv*", (route) =>
    route.fulfill({
      status: 413,
      contentType: "application/json",
      body: JSON.stringify({
        error: {
          code: "EXPORT_LIMIT_EXCEEDED",
          message: "Export limit exceeded",
          details: { limit: 10_000 },
        },
      }),
    }),
  );
  await exportSection.getByRole("button", { name: "Sites CSV" }).click();
  await expect(page.getByTestId("export-feedback")).toContainText(
    "Export exceeds the 10,000 rows limit.",
  );
  await page.unroute("**/api/exports/sites.csv*");

  // Direct API checks through Caddy gateway
  const anonSurveys = await request.get("/api/exports/surveys.csv");
  expect(anonSurveys.status()).toBe(401);
  expect((await anonSurveys.json()).error.code).toBe("UNAUTHORIZED");

  const unscopedGeoJson = await request.get("/api/exports/sites.geojson");
  expect(unscopedGeoJson.status()).toBe(400);
  expect((await unscopedGeoJson.json()).error.code).toBe("VALIDATION_ERROR");

  const invalidBboxGeoJson = await request.get("/api/exports/sites.geojson?bbox=not-a-bbox");
  expect(invalidBboxGeoJson.status()).toBe(400);
  expect((await invalidBboxGeoJson.json()).error.code).toBe("INVALID_BBOX");

  const halfSummaryDate = await request.get("/api/dashboard/summary?from=2026-01-01");
  expect(halfSummaryDate.status()).toBe(400);
  expect((await halfSummaryDate.json()).error.code).toBe("VALIDATION_ERROR");

  const viewerToken = await apiToken(request, "viewer");
  const halfExportDate = await request.get("/api/exports/surveys.csv?from=2026-01-01", {
    headers: { Authorization: `Bearer ${viewerToken}` },
  });
  expect(halfExportDate.status()).toBe(400);
  expect((await halfExportDate.json()).error.code).toBe("VALIDATION_ERROR");
});

test("memory-only auth persists across Map and Dashboard routes and viewer/admin download Surveys CSV", async ({
  page,
}) => {
  await openMapWorkspace(page);
  await signIn(page, "viewer");

  const nav = page.getByRole("navigation", { name: "Primary" });
  await nav.getByRole("link", { name: "Dashboard" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByTestId("auth-role")).toHaveText("viewer");

  await nav.getByRole("link", { name: "Map" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByTestId("auth-role")).toHaveText("viewer");

  await nav.getByRole("link", { name: "Dashboard" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByTestId("auth-role")).toHaveText("viewer");

  // Filter by Province 82 and explicit date range, then download Surveys CSV as viewer
  await page.getByLabel("Province", { exact: true }).selectOption("82");
  await expect(page).toHaveURL(/\/dashboard\?province=82$/);
  await page.getByLabel("Survey date from").fill("2026-01-01");
  await page.getByLabel("Survey date to").fill("2026-10-31");
  await page.getByRole("button", { name: "Apply filters" }).click();
  await expect(page).toHaveURL(/\/dashboard\?province=82&from=2026-01-01&to=2026-10-31$/);

  const exportSection = page.getByTestId("export-actions");
  const viewerDownloadPromise = page.waitForEvent("download");
  await exportSection.getByRole("button", { name: "Surveys CSV" }).click();
  const viewerDownload = await viewerDownloadPromise;
  expect(viewerDownload.suggestedFilename()).toBe("surveys-82.csv");
  const viewerCsv = await readDownloadedText(viewerDownload);
  expect(viewerCsv.buffer.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf]))).toBe(true);
  const viewerRows = parseCsvLines(viewerCsv.text);
  expect(viewerRows[0]?.join(",")).toBe(EXPECTED_SURVEYS_CSV_HEADER);
  expect(viewerRows.length).toBeGreaterThan(1);
  expect(viewerRows.slice(1).every((row) => row[0]!.startsWith("PNA-"))).toBe(true);
  expect(
    viewerRows.slice(1).every((row) => row[2]! >= "2026-01-01" && row[2]! <= "2026-10-31"),
  ).toBe(true);
  expect(viewerRows.slice(1).some((row) => row[6]!.includes("|"))).toBe(true);

  // Admin can also download Surveys CSV
  await page.getByRole("button", { name: "Sign out" }).click();
  await signIn(page, "admin");
  const adminDownloadPromise = page.waitForEvent("download");
  await exportSection.getByRole("button", { name: "Surveys CSV" }).click();
  const adminDownload = await adminDownloadPromise;
  expect(adminDownload.suggestedFilename()).toBe("surveys-82.csv");
  const adminCsv = await readDownloadedText(adminDownload);
  const adminRows = parseCsvLines(adminCsv.text);
  expect(adminRows[0]?.join(",")).toBe(EXPECTED_SURVEYS_CSV_HEADER);
  expect(adminRows.length).toBe(viewerRows.length);
});

test("Step 7 Survey creation invalidates and refreshes Dashboard metrics without leaving dirty state", async ({
  page,
  request,
}) => {
  await openMapWorkspace(page);
  const adminToken = await signIn(page, "admin");
  let createdSurveyId: string | null = null;

  try {
    // Visit /dashboard first so TanStack Query caches initial dashboard metrics
    const initialSummaryPromise = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/dashboard/summary" &&
        response.request().method() === "GET",
    );
    await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Dashboard" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    const initialSummary = (await (await initialSummaryPromise).json()) as {
      surveyCount: number;
    };
    const surveysCountValue = page
      .getByRole("region", { name: "Monitoring overview" })
      .locator("article")
      .filter({ has: page.getByRole("heading", { name: "Surveys in period" }) })
      .locator("p")
      .first();
    await expect(surveysCountValue).toHaveText(
      new Intl.NumberFormat("en-US").format(initialSummary.surveyCount),
    );

    // Navigate back to Map via <Link> and record a new Survey on TRG-001
    await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Map" }).click();
    await expect(page).toHaveURL(/\/$/);
    await page.getByRole("searchbox", { name: "Search sites" }).fill(SITE_CODE);
    const historyPromise = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === `/api/sites/${SITE_CODE}/surveys` &&
        response.request().method() === "GET",
    );
    await page.getByRole("button", { name: new RegExp(`Select site ${SITE_CODE}`) }).click();
    const history = (await (await historyPromise).json()) as {
      items: Array<{ lon: number; lat: number }>;
    };
    const knownPoint = history.items[0]!;
    const detail = page.getByRole("region", { name: "Site detail" });
    await detail.getByRole("button", { name: "Record Survey" }).click();
    const form = detail.getByRole("form", { name: "Create Survey" });
    await form.getByLabel("Survey date").fill(thailandToday());
    await form.getByLabel("Cover (%)").fill("88.5");
    await form.getByLabel("Longitude").fill(String(knownPoint.lon));
    await form.getByLabel("Latitude").fill(String(knownPoint.lat));
    await form.getByLabel("Species codes").fill("TH");
    await form.getByLabel("Note (optional)").fill("Step 8 dashboard refresh check");

    const createResponsePromise = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === `/api/sites/${SITE_CODE}/surveys` &&
        response.request().method() === "POST",
    );
    await form.getByRole("button", { name: "Save Survey" }).click();
    const createResponse = await createResponsePromise;
    expect(createResponse.status()).toBe(201);
    createdSurveyId = String((await createResponse.json()).id);
    await expect(detail.getByText("Survey saved successfully.")).toBeVisible();

    // Navigate back to /dashboard via <Link> and verify invalidated dashboard refetches updated count
    const refreshedSummaryPromise = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/dashboard/summary" &&
        response.request().method() === "GET",
    );
    await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Dashboard" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    const refreshedSummary = (await (await refreshedSummaryPromise).json()) as {
      surveyCount: number;
    };
    expect(refreshedSummary.surveyCount).toBe(initialSummary.surveyCount + 1);
    await expect(surveysCountValue).toHaveText(
      new Intl.NumberFormat("en-US").format(initialSummary.surveyCount + 1),
    );
  } finally {
    if (createdSurveyId) {
      const cleanup = await request.delete(`/api/surveys/${createdSurveyId}`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      expect(cleanup.status()).toBe(204);
    }
  }
});
