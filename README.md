# Seagrass Monitoring

PostGIS-backed API and map for seagrass Sites, Surveys, and survey history. The repository has separate `backend/` and `frontend/` npm projects. Docker Compose runs both with PostGIS and a Caddy gateway.

## Architecture

```text
Browser → Caddy → Next.js
                 └→ /api → NestJS → Drizzle → PostgreSQL/PostGIS
```

Caddy serves the web app and forwards `/api/*` requests to NestJS after removing `/api`. The frontend groups UI and data access by feature. Axios handles HTTP requests, Zod validates API responses, TanStack Query manages server data, and Zustand holds workspace and session state.

The NestJS backend uses `domain/`, `application/`, `infrastructure/`, and `presentation/` layers across its business features (`auth`, `sites`, `surveys`, `dashboard`, `exports`). `site-survey-workflows/` coordinates transactions that span Sites and Surveys. The standalone importer reuses those write rules without starting NestJS. Startup applies migrations and imports seed data before opening the API.

## Technology stack

| Area | Technologies |
|---|---|
| Runtime and language | Node.js 22, TypeScript |
| Backend | NestJS, Drizzle ORM, PostgreSQL, PostGIS |
| Frontend | Next.js, React, MapLibre GL, Tailwind CSS |
| Frontend data and state | Axios, Zod, TanStack Query, Zustand |
| Gateway and local services | Docker Compose, Caddy |
| Testing and linting | Vitest, Playwright, Oxlint |

## Project structure

```text
.
├── backend/
│   ├── src/
│   │   ├── auth/                 # Authentication and access control
│   │   ├── sites/                # Site and Province APIs
│   │   ├── surveys/              # Survey API and status queries
│   │   ├── dashboard/            # Analytics dashboard aggregation APIs
│   │   ├── exports/              # Bounded CSV and GeoJSON export APIs
│   │   ├── site-survey-workflows/ # Cross-feature transactions
│   │   ├── import/               # Seed parsers and importer
│   │   ├── platform/             # Database, health, HTTP, errors
│   │   └── shared/               # Shared application and spatial code
│   ├── seed-data/                # Imported source files
│   └── tests/                    # Unit and PostGIS integration tests
├── frontend/
│   ├── src/
│   │   ├── app/                  # Next.js routes (/ and /dashboard) and providers
│   │   ├── features/             # Auth, map, sites, surveys, provinces, dashboard, exports
│   │   └── lib/                  # Shared API client
│   ├── e2e/                      # Playwright tests
│   └── scripts/                  # E2E support scripts
├── gateway/                      # Caddy reverse proxy
├── docs/adr/                     # Architecture decisions
├── specs/                        # Feature specifications
├── .github/workflows/            # Path-scoped CI
├── docker-compose.yml
├── .env.example
├── DESIGN.md
└── README.md
```

Backend and frontend are separate npm projects with independent manifests and lockfiles.

## Run locally

```sh
cp .env.example .env
```

Set a private `JWT_SECRET` of at least 32 characters in `.env`, then start the stack:

```sh
docker compose up --build --wait -d
```

Open <http://localhost:8080>. The API health endpoint is <http://localhost:8080/api/health>; Swagger UI is at <http://localhost:8080/api/docs>.

API startup applies migrations, imports seed data, optionally seeds development accounts, then starts the server. Compose enables development account seeding. The database and gateway bind to loopback; Caddy is the only browser-facing entry point.

Stop the stack without deleting its database:

```sh
docker compose down
```

Never add `-v` unless you intend to erase the database volume.

## Seed data

The importer reads `backend/seed-data/` and serializes runs with a PostgreSQL advisory lock. It inserts new records, skips existing identities without overwriting them, and reports rejected rows in `reports/import_report.csv`.

Run it again with:

```sh
docker compose exec api npm run import
```

For a host-shell import, set `PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD`, and `PGDATABASE`. The local npm process does not load Compose’s `.env`.

## Accounts and access

Development accounts are inserted only when `SEED_DEVELOPMENT_ACCOUNTS=true`. Existing accounts are not reset.

| Role | Email | Password |
|---|---|---|
| Viewer | `dev-viewer@example.test` | `dev-viewer-password` |
| Editor | `dev-editor@example.test` | `dev-editor-password` |
| Admin | `dev-admin@example.test` | `dev-admin-password` |

Use these credentials and the example signing secret only for local development. Do not enable development account seeding in deployments.

Site browsing is public. Survey history requires a Viewer, Editor, or Admin account. Site and Survey writes require an Admin. Protected requests check the user’s current active status and role. Access tokens expire after 15 minutes.

Login example:

```sh
curl -X POST http://localhost:8080/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"dev-viewer@example.test","password":"dev-viewer-password"}'
```

The response contains a Bearer access token. Login is limited to 20 attempts per 60 seconds per client IP. The limit is in-memory and resets when the API restarts.

## API and data rules

| Endpoint | Access | Purpose |
|---|---|---|
| `GET /api/sites` | Public | Search and paginate active Sites |
| `GET /api/sites.geojson?bbox=minLon,minLat,maxLon,maxLat` | Public | Sites in a WGS84 map viewport |
| `GET /api/sites/:code` | Public | Site geometry and latest Survey summary |
| `GET /api/provinces.geojson?bbox=...` | Public | Provinces in a WGS84 map viewport |
| `GET /api/reference.geojson?bbox=minLon,minLat,maxLon,maxLat&zoom=10` | Public | Reference polygons intersecting a WGS84 viewport |
| `GET /api/surveys.geojson?bbox=minLon,minLat,maxLon,maxLat` | Viewer, Editor, Admin | Minimal bounded Survey point IDs and WGS84 coordinates (max 1,000) |
| `GET /api/sites/:code/surveys` | Viewer, Editor, Admin | Paginated Survey history |
| `POST /api/sites`, `PATCH /api/sites/:code`, `DELETE /api/sites/:code` | Admin | Create, update, or retire a Site |
| `POST /api/sites/:code/surveys`, `PATCH /api/surveys/:id`, `DELETE /api/surveys/:id` | Admin | Create, update, or delete a Survey |
| `GET /api/dashboard/summary?province=&from=&to=` | Public | Active Site count/area and date-filtered Survey count |
| `GET /api/dashboard/site-status?province=` | Public | Current Site status counts across all 5 canonical statuses |
| `GET /api/dashboard/provinces?province=` | Public | Per-Province active Site counts and areas (including 0-Site Provinces) |
| `GET /api/dashboard/survey-trends?province=&from=&to=` | Public | Continuous zero-filled monthly mean Survey cover trend |
| `GET /api/exports/sites.csv?province=` | Public | Bounded active Site CSV (max 10,000 rows) |
| `GET /api/exports/surveys.csv?province=&from=&to=` | Viewer, Editor, Admin | Bounded Survey CSV for active Sites (max 10,000 rows) |
| `GET /api/exports/sites.geojson?bbox=&province=` | Public | Scoped (`bbox` and/or `province`) active Site GeoJSON (max 2,000 Sites) |

Sites use soft deletion; their codes remain reserved, and Sites with Surveys cannot be deleted. Site creation and geometry updates require valid geometry with positive-area overlap with a Province. Updates require the current Site version; stale versions return `409 VERSION_CONFLICT`.

Survey locations must be within 50 meters of their Site. Dates cannot be in the future in Thailand. Cover must be 0–100 with at most two decimal places. Species codes must exist. Geometry PATCH acquires the geometry advisory lock before the Site row lock. Survey-only writes never acquire the geometry advisory lock; their lock order is Site row, then Survey row when updating or deleting an existing Survey. Create and importer writes lock the Site row before checking distance and inserting.

Site status is calculated from the average Survey cover on its latest survey date: `very_good`, `good`, `fair`, `poor`, or `no_data`. Errors use `{ "error": { "code": "...", "message": "...", "details": {} } }`.

### Reference GIS layer

`npm run import:reference` in `backend/` imports the extracted SHP/SHX/DBF components in `seed-data/seagrass_large_utm` separately from Site seed data. The source has no PRJ file (and the original ZIP is not present); the importer declares EPSG:32647, transforms into WGS84, keeps stable source-row identities and provenance, reports rejected records, and can rerun without duplicating features. A versioned migration also stores a generated EPSG:32647 geometry for metric low-zoom simplification; existing imported rows are backfilled automatically. `GET /api/reference.geojson` requires a WGS84 `bbox` and integer `zoom` from 0 to 24. Zoom 0–11 simplifies each projected feature before dissolving by `(source_file, density)` and 0.05° spatial cell, then returns WGS84 with five-decimal coordinates and `featureCount` for every intersecting source feature; zoom 12–13 returns per-feature metric topology-preserving simplified geometry; zoom 14 and above returns unsimplified full-detail geometry with source-row `id` and `{ sourceFile, density }` properties. Results are not truncated.

For a disposable PostGIS database with `PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD`, and `PGDATABASE` set:

```sh
cd backend
npm run build
node dist/platform/database/migrate.js
REFERENCE_DATA_DIR="$(pwd)/seed-data/seagrass_large_utm" npm run import:reference
npm run benchmark:reference
```

For a PostgreSQL shared-buffer-cold run, clone the populated disposable database from an admin connection (`CREATE DATABASE ref_probe_cold TEMPLATE ref_probe;`), then run `PGDATABASE=ref_probe_cold npm run benchmark:reference` before querying the clone's reference table. Use a fresh clone name for another run. This does not clear the host OS page cache.

Measured on 20,000 imported rows (0 rejected) against the **full Province 82 (Phang Nga)** bounding box from `backend/seed-data/provinces.geojson`, request `http://127.0.0.1:45207/reference.geojson?bbox=97.9,8.45,98.95,9.1&zoom=10` (the benchmark chooses a new ephemeral port each run), representing all **3,254** intersecting source features dissolved into 742 density-cell MultiPolygons (0 dropped); response body **462,901 bytes**. One first HTTP request against a fresh PostgreSQL database clone and ten sequential warm requests:

| PostgreSQL buffer-cold first request | Warm p50 | Warm p95 | Warm max | Warm variance |
|---:|---:|---:|---:|---:|
| 297.443 ms | 199.710 ms | 211.351 ms | 211.351 ms | 23.882 ms² |

Environment: Linux x64, AMD Ryzen 7 7730U (16 logical CPUs), 8.01 GB RAM, Node.js 26.14.0, PostgreSQL 16.4 with PostGIS (`postgis/postgis:16-3.4`) and `shared_buffers=128MB`; fresh database clone `audit_benchmark_stored`. The first request followed benchmark process startup with no prior reference-table query against the new clone; PostgreSQL relation buffers were cold, while OS page cache was not cleared. Across the HTTP requests and later `EXPLAIN`, table counters were 19,226 heap hits/934 reads and 217 index hits/0 reads. `EXPLAIN (ANALYZE, BUFFERS)` used `Bitmap Index Scan on idx_reference_features_geom` (3,254 rows), and SQL execution took 183.618 ms. The benchmark prints the request, source/returned feature counts, per-run payload size, timing distribution, environment/cache counters, and full query plan. Every measured request was below 500,000 bytes and 300 ms, but the 297.443 ms cold measurement has only 2.557 ms of headroom; a prior query without stored projected geometry measured 302.367 ms cold on this machine. An OS-cache-cold result was not measured.

## Map

The map loads Sites and Provinces for the current viewport. Search, filters, and pagination apply only to the loaded Sites, not a nationwide catalogue. Selecting a table row zooms to its Site; selecting a polygon opens its details.

Sign in to view Survey history and plot its loaded observation points. Admins can create, rename, edit boundaries, and retire Sites, and create, edit, or delete Surveys from the map. Anonymous users can browse Sites; Viewer and Editor accounts can also view Survey history, but only Admins can write. The UI uses keyboard-accessible editing controls and adapts to narrow screens. The map uses OpenFreeMap tiles and needs network access.

Viewer, Editor, and Admin accounts can inspect up to 1,000 protected Survey point IDs/coordinates in the current bbox at zoom 12 or higher, without selecting a Site. A selected Site instead plots its loaded Survey points at any zoom. Switching off Surveys or signing out cancels the viewport request and removes protected points; the map response never includes notes or audit data.

The Basemap selector switches between [OpenFreeMap Liberty](https://tiles.openfreemap.org/styles/liberty) (default) and [OpenFreeMap Bright](https://tiles.openfreemap.org/styles/bright) without replacing the map. Attribution remains visible for OpenFreeMap, OpenStreetMap data (ODbL), and OpenMapTiles. Bright style code is BSD 3-Clause and its design CC BY 4.0 ([licenses](https://github.com/hyperknot/openfreemap/blob/main/LICENSE.md)). The public service needs no key and states no online request limit ([provider](https://openfreemap.org/)); it runs [as-is, without an availability SLA](https://openfreemap.org/tos/).

Workspace links accept public `site`, `province`, `status`, and `q` query parameters. A linked Site loads by code even outside the initial viewport; Back/Forward restores selection and filters. Invalid values are ignored, and retired or missing Sites show a recoverable not-found state. Links never contain credentials or protected Survey data; sign-in remains required for Survey history.

## Dashboard and exports

The `/dashboard` route is reachable from the shared `Map` / `Dashboard` header navigation; in-memory authentication state persists across routes. Filters (`province`, `from`, `to`) synchronize with the URL query string and work at 375 px with keyboard access.

- **Metric semantics:** Active Site count, **Sum of Site areas** (sum of stored `area_rai`; Sites may overlap), Province breakdown (ordered by Province code ascending, including 0-Site Provinces), and current Site status remain all-time/current under the optional 2-digit `province` filter. Date filters (`from` and `to`, supplied together or omitted) scope only `Surveys in period` and the monthly cover trend (binned by `surveyed_on`, defaulting to the last 12 calendar months in `Asia/Bangkok` and capped at 120 calendar months, with empty months zero-filled as `averageCoverPercent: null, surveyCount: 0`).
- **Bounded exports:** `sites.csv` and `surveys.csv` return UTF-8 BOM CSV (`\r\n`, RFC 4180 quoting, text-only formula neutralization) capped at 10,000 rows; omitting `from`/`to` on `surveys.csv` exports all matching Surveys up to the cap with sorted `|`-joined species codes. `sites.geojson` requires `bbox` and/or `province` (`400 VALIDATION_ERROR` when both are omitted, `400 INVALID_BBOX` when malformed) and is capped at 2,000 Sites. Exceeding any export cap returns `413 EXPORT_LIMIT_EXCEEDED` before serialization without truncating results.

## Development and tests

Install and build each app independently:

```sh
npm --prefix backend ci
npm --prefix frontend ci
npm --prefix backend run build
npm --prefix frontend run build
```

Run tests:

```sh
npm --prefix backend run test:unit
npm --prefix frontend test
```

Backend integration tests need `IMPORT_TEST_DATABASE_URL` set to a disposable PostGIS database. Run them with `npm --prefix backend run test:integration`. Frontend lint uses `npm --prefix frontend run lint`.

Playwright E2E uses an isolated Compose project and database volume. From `frontend/`, install Chromium with `npx playwright install chromium`, then run `npm run test:e2e`. It does not use or stop the development stack.

GitHub Actions runs backend unit tests and frontend tests for changes in their respective directories. CI does not run PostGIS integration tests or Playwright E2E.