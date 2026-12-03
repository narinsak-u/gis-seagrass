# Design decisions

## Geometry and validation

PostGIS stores province and site boundaries as `geometry(MultiPolygon, 4326)` and survey locations as `geometry(Point, 4326)`. These column types enforce geometry type and SRID. GiST indexes support future spatial queries; Step 1 implements no spatial API.

The database enforces required fields, foreign keys, allowed user roles, positive site versions, survey cover between 0 and 100, permanent Site-code uniqueness, and uniqueness for present survey references. Foreign keys restrict deletion of referenced records. Application validation is limited to the seed importer; it does not repair geometry or require boundary containment.

## Soft-deleted Site codes

Step 2 import treats every existing Site code as reserved, including codes on Soft-deleted sites. It skips those source records without overwriting or restoring historical Sites. Restoring a Site requires an explicit action outside Step 2; surveys cannot import against Soft-deleted Sites.

## Step 3 Site API policy

Site codes remain permanently reserved after soft deletion; the database enforces uniqueness across historical and active rows. API reads include active Sites only, including when the optional status filter is present. A Site with any linked Surveys cannot be soft-deleted.

Active Site interiors may overlap by at most 1 m². New API Sites, geometry `PATCH /sites/:code` updates, and imported Sites reject larger geodesic intersection areas (`409 SITE_OVERLAP` in API, row-specific `SITE_OVERLAP` in import); boundary-only contact and overlaps of up to 1 m² are accepted, while name-only `PATCH` skips overlap checks. Soft-deleted geometries do not block writes, but their codes remain reserved. Geometry edits that would strand linked Surveys beyond 50 m return `409 SURVEYS_OUTSIDE` with numerically sorted, lossless string `error.details.surveyIds`.

Step 3 initially shipped unauthenticated writes. Step 5 requires an active admin token for every Site write.

## Step 4 Survey API policy

Site status is derived from current Survey rows, not stored as a cache. POST and PATCH return the flat Survey representation with top-level `siteStatus`. DELETE remains `204` with no response body; the derived status reflects deletion on its next calculation.

## Step 5 access and audit policy

Site map, list, detail, and derived status reads remain public. Survey listing requires an active viewer, editor, or admin; all Site and Survey writes require an active admin. Access tokens carry a user ID and expire after 900 seconds. Protected requests resolve the user's current active flag and role from the database, so disabling or changing a user takes effect on the next request. Role checks run before resource lookup; login body-parser failures are handled as described under Backend architecture, while other malformed JSON is rejected by the HTTP parser first.

The server records the authenticated actor on Site and Survey creation and updates, including species-only Survey changes and Site soft deletion. Clients cannot supply actor or timestamp fields. Survey hard deletion removes the row and species links, so no actor history survives it.

Site PATCH locks the Site row and compares the client's version within the update transaction. Only one concurrent update with a given version can commit. A stale authorized request receives the current Site PATCH GeoJSON Feature at `error.details.current`; this does not expose Site data to callers lacking access.

Development account seeding requires an explicit flag and inserts only missing accounts. API startup requires a deployment-specific `JWT_SECRET`; the example signing secret and credentials are for local development only.

## Step 8 dashboard and export policy

Dashboard read endpoints (`/dashboard/summary`, `/dashboard/site-status`, `/dashboard/provinces`, `/dashboard/survey-trends`) and `GET /exports/sites.csv` and `GET /exports/sites.geojson` are public; `GET /exports/surveys.csv` requires an active `viewer`, `editor`, or `admin` token. Neither dashboard aggregates nor exports include audit (`created_by`, `updated_by`), credential (`password_hash`), photo (`photo_key`), note (`note`), or Soft-deleted Site fields.

Active Site counts, `Sum of Site areas` (sum of stored `area_rai`, not geometric union, since Sites may overlap), Province breakdown (`provinces` `LEFT JOIN` active `sites`, ordered by `code ASC` including 0-Site Provinces), and current Site status (all 5 canonical buckets derived via `deriveSiteStatus`) remain all-time/current under the optional 2-digit `province` filter. Queries keep active-Site and Survey/species aggregations separate so joins never double-count Sites or Surveys; valid 2-digit non-existent Province codes return `200` with zeroed/empty aggregates.

Survey date filters (`from` and `to`) scope only `surveyCount` in `summary` and monthly `survey-trends` (binned by `surveyed_on`, never `created_at`). Dashboard date endpoints share one validator: supply both `from` and `to` as strict `YYYY-MM-DD` calendar dates (`from <= to`, max 120 calendar months) or omit both to default to the last 12 calendar months ending at the current `Asia/Bangkok` month. `survey-trends` returns a continuous zero-filled series (`averageCoverPercent: null, surveyCount: 0` for empty months), rounding `totalAreaRai` and `averageCoverPercent` to 2 decimal places at response mapping.

Exports enforce bounded queries via `LIMIT N + 1` before setting attachment headers or serializing: `10,000` rows for `sites.csv` and `surveys.csv`, and `2,000` Sites for `sites.geojson`. Exceeding a limit throws `EXPORT_LIMIT_EXCEEDED` mapped to HTTP `413` with `{ limit }` in `error.details` and never truncates results. `sites.geojson` requires at least one of `bbox` or `province` (`400 VALIDATION_ERROR` when unscoped; `400 INVALID_BBOX` on malformed `bbox`) and preserves `[lon, lat]` WGS84 coordinates ordered by `code ASC`. Omitting `from`/`to` on `surveys.csv` exports all matching active-Site Surveys up to the 10,000-row cap (half-specified ranges return `400 VALIDATION_ERROR`), joining sorted species codes with `|`. CSV responses emit UTF-8 BOM (`\uFEFF`), `\r\n` line endings, RFC 4180 quoting, and `'`-prefix formula neutralization (`=`, `+`, `-`, `@`, `\t`, `\r`) on text columns only so numeric coordinates remain unprefixed.

## Backend architecture

Keep one pool-backed Drizzle provider per process entrypoint. The API composition root shares its provider across migrations, startup import, and Nest, then closes it once. The standalone importer owns and closes its provider without starting Nest. Its session advisory lock stays pinned to one pool client.

Per [ADR-0002](docs/adr/0002-flat-clean-architecture-naming.md), HTTP features (`sites`, `surveys`, and `auth`) each own four flat physical Clean Architecture layers—`domain`, `application`, `infrastructure`, and `presentation`—and read/export features (`dashboard`, `exports`, and `reference`) own flat `application`, `infrastructure`, and `presentation` layers reusing shared Site/Survey domain rules, without nested `http`, `dto`, `contracts`, `use-cases`, `repositories`, `transactions`, or `security` subfolders. `site-survey-workflows` uses flat `application` and `infrastructure` layers, and `import` keeps `parser`, flat `application`, and `infrastructure`. File names express responsibility directly: role-honest application entrypoints (`AuthService`, `SiteQueries`, `SurveyCommands`, `SiteSurveyCoordinator`, `import-sites.ts`, `import-surveys.ts`), repository ports as `*.repository.ts` in `application/` with concrete `drizzle-*.repository.ts` adapters in `infrastructure/`, non-repository application ports as `*.port.ts` (`site-survey-read.port.ts`, `transaction-runner.port.ts`), presentation files as `*.controller.ts`, `*.guard.ts`, `*.dto.ts`, `*.validation.ts`, and `*.openapi.ts`, singular domain files in `domain/`, and `auth-token.ts` directly in `auth/application/`. Platform owns database schema and migrations, health checks, and global HTTP error mapping. Shared application errors, generic input checks, and WGS84 geometry rules live outside feature modules. External feature use goes through public module exports; adapters stay private to composition roots. These layer boundaries are documented guidance; no static architecture spec enforces them.

Nest modules are composition roots, not one module per layer. `SitesModule` and `SurveysModule` register their presentation controllers and read adapters. The single root `SiteSurveyModule` in `site-survey-workflows` wires cross-feature workflows to feature-owned Drizzle repositories. Application-port tokens register their Drizzle implementations with `useClass` where consumers use only the port; no concrete-token aliases are added. Import composes those repositories in its CLI infrastructure. Do not add duplicate feature submodules or infrastructure Nest modules for provider registration.

Workflows spanning Sites and Surveys go through the application-level `SiteSurveyCoordinator`. It owns transaction sequencing and passes one opaque `SiteWriteTransaction` context through Site- and Survey-owned repository ports (`*.repository.ts`) and `transaction-runner.port.ts`. The Drizzle transaction runner and `site-survey-workflows/infrastructure/drizzle-transaction.ts` adapter alone unwrap that context. `SurveyCommands` handles Survey writes, including imports; its shared update/delete lock helper locks the active Site before the Survey row, preserving Site locking and per-Survey rollback. Imports keep null actor history.

Import owns `parser`, flat `application` (`import-sites.ts`, `import-surveys.ts`), and `infrastructure` responsibilities while remaining a standalone CLI. It composes Site and Survey operations without starting the HTTP application. Auth login and active-user/current-role lookups use `auth.repository.ts` with Drizzle-owned persistence (`drizzle-auth.repository.ts`). Presentation controllers contain no database queries.

Per [ADR-0003](docs/adr/0003-drizzle-first-query-policy.md), repositories default to Drizzle's typed query builder (`.select()`, `.insert()`, `.update()`, `.delete()`, joins, `.for('update')` row locks, `.onConflictDoNothing()`, and `$with` CTEs) with targeted parameterized `sql<T>` expressions for PostgreSQL/PostGIS functions, explicit casts, and literal-substring `strpos` predicates. `DrizzleSurveyStatusRepository` and `DrizzleSurveyWriteRepository` share the internal `surveys/infrastructure/latest-cover-percentages.ts` CTE helper across both pool and transaction executors. Complete raw SQL (`execute`/`query`) is retained only where materially clearer or required at the driver boundary: `deriveSiteSpatial()` in `drizzle-site-write.repository.ts` (4-stage `WITH ... MATERIALIZED` PostGIS CTE), plus the untouched import reference-data geometry validation (`import/infrastructure/reference-data.ts`), pinned-client session advisory lock (`import/infrastructure/advisory-lock.ts`), and pool-level PostGIS health check (`platform/health/health.controller.ts`). This keeps spatial behavior and transaction boundaries explicit without adding generic repositories or GIS wrappers.

HTTP request DTOs use one global transforming, whitelisting `ValidationPipe`; query conversion is explicit. Survey DTOs own ordinary field validation; `parseSurveyInput` keeps coordinate-pair, strict calendar-date, and raw JSON `cover_percent` precision rules. Request bodies are not coerced, except parser failures on `POST /auth/login` are replaced with an empty body so throttling runs before normal validation rejects it.

Backend specs sit beside their source owners and use Vitest `expect` assertions. TypeScript emits Nest decorator metadata for those specs; `npm test` builds compiled subprocess targets first. Database-backed specs run serially only with `IMPORT_TEST_DATABASE_URL` pointing at disposable PostGIS.

## Frontend architecture

Frontend stays feature-first: UI lives in `components/`, feature hooks in `hooks/`, and feature contracts remain feature-owned. One Axios client owns same-origin `/api` transport, its 10-second timeout, cancellation, blob downloads (parsing JSON error blobs for `413 EXPORT_LIMIT_EXCEEDED`, `401`, and `400` and revoking temporary object URLs), and normalized errors; Site, Province, Survey, Dashboard, login, and identity response boundaries parse with Zod. TanStack Query owns remote data, request lifecycle, and caching; Zustand owns shared Site-workspace filters, pagination, and selection plus memory-only auth session state (`AuthProvider` lives in the root layout so sessions persist across `/` and `/dashboard`), while `/dashboard` synchronizes `province`, `from`, and `to` filters with URL search params and renders lightweight custom SVG charts and HTML tables. Step 7 Site and Survey mutations invalidate `["dashboard"]` query keys on success. Protected requests receive their token explicitly. Survey query keys include a session epoch so account changes cannot reuse prior-session history; logout and `401` clear the protected Survey cache. Site and Province geometry requests remain bounded to the current viewport; table filtering and pagination do not provide nationwide search, and Survey map points show loaded selected-Site history pages (at any zoom) or bounded protected viewport points from `GET /api/surveys.geojson` at zoom 12+ when no Site is selected (`401`/logout clears both cache and plotted points). Map controls expose Sites, Provinces, and Surveys visibility toggles, OpenFreeMap Liberty/Bright switching with style-failure fallback on the single MapLibre instance, and allowlisted public workspace URL parameters (`site`, `province`, `status`, `q`).
Authenticated admins have Site and Survey editing controls; anonymous, Viewer, and Editor sessions remain read-only, while API authorization enforces write permissions independently of the UI. Mutations preserve workspace filters, selection, and viewport; a stale unauthorized response is scoped to its initiating session and cannot clear a newer login's protected Survey history. Editing is keyboard accessible and usable at a 375 px viewport.

Tests live under each feature's `tests/` directory and use Vitest assertions; shared library tests live in `src/lib/tests/`.

## Migration ordering

Drizzle's migration journal applies `0000_enable_postgis.sql` before `0001_create_schema.sql`, so PostGIS types and functions exist before schema creation. Step 3 adds `0002_reserve_site_codes.sql` to enforce permanent Site-code uniqueness without rewriting applied migrations. Step 5 adds `0003_add_active_users.sql`, defaulting existing users to active. The Step 3 Senior add-on adds `0004_create_reference_features.sql` for the separate GiST-indexed `reference_features` layer. The API runs migrations before opening its HTTP listener. The migration runner records applied migrations and can be rerun without blindly replaying DDL.

## Concurrency and scaling limits

Site geometry creates, geometry `PATCH /sites/:code` updates, and Site imports acquire transaction-scoped advisory lock `192837466` before any Site row lock, overlap check, and write. Name-only `PATCH` and Survey-only writes never acquire `192837466`. Survey creates and imports lock the active Site row `FOR UPDATE` before checking the 50 m distance; Survey updates and deletes lock the active Site row `FOR UPDATE` then the Survey row `FOR UPDATE`. The importer session lock `192837465` is acquired before per-record import transactions. Lock ordering is strictly `192837465` → `192837466` → Site row `FOR UPDATE` → Survey row `FOR UPDATE`, preventing deadlocks across concurrent Site creates, geometry edits, Survey writes, and imports (verified on disposable PostGIS).

No worker model, replicas, load balancing, or production scaling configuration exists. Design those policies when their use cases are in scope; do not infer them from the schema or import lock.

## Development security limits

Compose publishes the database for local tooling and Caddy as the only browser-facing entrypoint; API and Web have no host ports. Caddy overwrites `X-Forwarded-For`, and Nest trusts exactly one proxy hop.

Only `POST /auth/login` is throttled at 20 attempts per 60 seconds per client IP. Nest's in-memory counters reset on restart and do not span API replicas; shared storage is out of scope.

Compose credentials and development accounts are not production-safe. `.env` is for private local overrides, not committed secrets. This stack has no production secret management or hardening; do not enable development seeding or use the example signing secret in deployments.
