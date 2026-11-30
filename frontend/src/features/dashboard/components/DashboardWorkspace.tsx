"use client";

import { useEffect, useId, useState, type FormEvent, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { ApiClientError } from "@/src/lib/api";
import { AuthControls } from "@/src/features/auth/components/AuthControls";
import { ExportActions } from "@/src/features/exports/components/ExportActions";
import { AppHeader } from "@/src/features/shared/components/AppHeader";
import {
  buildDashboardSearchParams,
  EMPTY_DASHBOARD_FILTERS,
  parseDashboardFilters,
  validateDashboardFilters,
  type DashboardFilters,
} from "../filters";
import {
  dashboardProvincesQueryOptions,
  dashboardSiteStatusQueryOptions,
  dashboardSummaryQueryOptions,
  dashboardSurveyTrendsQueryOptions,
} from "../hooks/dashboard-query";
import type { DashboardPanelStatus } from "./DashboardSectionState";
import { DashboardSummary } from "./DashboardSummary";
import { ProvinceStats } from "./ProvinceStats";
import { SiteStatusChart } from "./SiteStatusChart";
import { SurveyTrendChart } from "./SurveyTrendChart";

export interface DashboardWorkspaceProps {
  /** Extension slot for Ticket 05 bounded CSV and GeoJSON export controls. */
  exportActions?: ReactNode | ((activeFilters: DashboardFilters) => ReactNode);
}

function getQueryStatus(query: {
  isPending: boolean;
  isError: boolean;
}): DashboardPanelStatus {
  if (query.isPending) return "loading";
  if (query.isError) return "error";
  return "ready";
}

function getQueryErrorMessage(error: unknown): string | null {
  if (!error) return null;
  if (error instanceof ApiClientError) return error.message;
  return error instanceof Error ? error.message : "Unable to load dashboard data.";
}

/** Interactive Analytics Dashboard workspace with URL-synced filters and accessible charts. */
export function DashboardWorkspace({ exportActions }: DashboardWorkspaceProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const searchParamsKey = searchParams.toString();

  const parsedUrl = parseDashboardFilters(searchParams);
  const urlFilters = parsedUrl.filters;
  const urlProvinceValid = parsedUrl.provinceValid;
  const urlAllValid = parsedUrl.provinceValid && parsedUrl.dateRangeValid;
  const urlValidationError = parsedUrl.provinceError ?? parsedUrl.dateError;

  const [draftFilters, setDraftFilters] = useState<DashboardFilters>(urlFilters);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    const next = parseDashboardFilters(new URLSearchParams(searchParamsKey));
    setDraftFilters(next.filters);
    setFormError(null);
  }, [searchParamsKey]);

  const provinceSelectId = useId();
  const fromInputId = useId();
  const toInputId = useId();
  const filterErrorId = useId();

  const activeProvince = urlProvinceValid && urlFilters.province ? urlFilters.province : undefined;
  const activeFrom = urlAllValid && urlFilters.from ? urlFilters.from : undefined;
  const activeTo = urlAllValid && urlFilters.to ? urlFilters.to : undefined;

  // Unfiltered provinces list powers the Province filter dropdown regardless of active filter.
  const allProvincesQuery = useQuery(dashboardProvincesQueryOptions());
  const summaryQuery = useQuery(
    dashboardSummaryQueryOptions({
      province: activeProvince,
      from: activeFrom,
      to: activeTo,
      enabled: urlAllValid,
    }),
  );
  const siteStatusQuery = useQuery(
    dashboardSiteStatusQueryOptions({
      province: activeProvince,
      enabled: urlProvinceValid,
    }),
  );
  const provincesTableQuery = useQuery(
    dashboardProvincesQueryOptions({
      province: activeProvince,
      enabled: urlProvinceValid,
    }),
  );
  const surveyTrendsQuery = useQuery(
    dashboardSurveyTrendsQueryOptions({
      province: activeProvince,
      from: activeFrom,
      to: activeTo,
      enabled: urlAllValid,
    }),
  );

  function pushFilters(next: DashboardFilters) {
    const query = buildDashboardSearchParams(next).toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }

  function handleProvinceChange(nextProvince: string) {
    const updatedDraft = { ...draftFilters, province: nextProvince };
    setDraftFilters(updatedDraft);
    const validatedDraft = validateDashboardFilters(updatedDraft);
    if (validatedDraft.provinceValid && validatedDraft.dateRangeValid) {
      setFormError(null);
      pushFilters(validatedDraft.filters);
      return;
    }
    if (validatedDraft.provinceValid && parsedUrl.dateRangeValid) {
      setFormError(validatedDraft.dateError);
      pushFilters({
        province: validatedDraft.filters.province,
        from: urlFilters.from,
        to: urlFilters.to,
      });
    }
  }

  function handleApplyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const validated = validateDashboardFilters(draftFilters);
    if (!validated.provinceValid || !validated.dateRangeValid) {
      setFormError(validated.provinceError ?? validated.dateError);
      return;
    }
    setFormError(null);
    pushFilters(validated.filters);
  }

  function handleResetFilters() {
    setDraftFilters(EMPTY_DASHBOARD_FILTERS);
    setFormError(null);
    router.replace(pathname, { scroll: false });
  }

  const provinceOptions = allProvincesQuery.data?.provinces ?? [];
  const activeProvinceEntry = activeProvince
    ? provinceOptions.find((item) => item.code === activeProvince)
    : undefined;
  const activeProvinceLabel = activeProvince
    ? activeProvinceEntry
      ? `${activeProvinceEntry.code} — ${activeProvinceEntry.nameTh}`
      : `Province ${activeProvince}`
    : "All Provinces";

  const activePeriod =
    summaryQuery.data?.surveyPeriod ??
    surveyTrendsQuery.data?.surveyPeriod ??
    (activeFrom && activeTo ? { from: activeFrom, to: activeTo } : null);

  const visibleValidationError = formError ?? urlValidationError;
  const hasAnyFilter =
    Boolean(urlFilters.province) ||
    Boolean(urlFilters.from) ||
    Boolean(urlFilters.to) ||
    Boolean(draftFilters.province) ||
    Boolean(draftFilters.from) ||
    Boolean(draftFilters.to);

  const defaultExportActions = (
    <ExportActions
      province={activeProvince ?? ""}
      provinceLabel={activeProvinceLabel}
      from={activeFrom ?? ""}
      to={activeTo ?? ""}
      provinceValid={urlProvinceValid}
      dateRangeValid={urlAllValid}
    />
  );

  const renderedExportActions =
    exportActions === undefined
      ? defaultExportActions
      : typeof exportActions === "function"
        ? exportActions({
            province: activeProvince ?? "",
            from: activeFrom ?? "",
            to: activeTo ?? "",
          })
        : exportActions;

  return (
    <div className="flex min-h-dvh w-full flex-col bg-[#EEF4F5] text-[#0F292E]">
      <AppHeader
        activeRoute="dashboard"
        brandAsHeading={false}
        headerActions={<AuthControls />}
      />

      <main className="mx-auto w-full max-w-7xl flex-1 space-y-5 px-3 py-4 sm:px-6 sm:py-6">
        <div className="space-y-3">
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-[#0F292E] sm:text-xl">
              Analytics Dashboard
            </h1>
            <p className="mt-1 text-xs text-[#436066] sm:text-sm">
              Aggregate seagrass monitoring metrics across active Sites and date-scoped Surveys.
            </p>
          </div>
          {renderedExportActions && (
            <section
              aria-label="Data exports"
              data-testid="dashboard-export-slot"
              className="w-full"
            >
              {renderedExportActions}
            </section>
          )}
        </div>

        <section
          aria-label="Dashboard filters"
          className="rounded-xl border border-[#CFDDE0] bg-white p-4 shadow-xs"
        >
          <form onSubmit={handleApplyFilters} noValidate className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="min-w-0">
                <label
                  htmlFor={provinceSelectId}
                  className="mb-1 block text-xs font-medium text-[#0F292E]"
                >
                  Province
                </label>
                <select
                  id={provinceSelectId}
                  name="province"
                  value={draftFilters.province}
                  onChange={(event) => handleProvinceChange(event.target.value)}
                  className="w-full rounded-lg border border-[#CFDDE0] bg-white px-2.5 py-2 text-xs text-[#0F292E] focus-visible:border-[#0D6E6E] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#0D6E6E]"
                >
                  <option value="">All Provinces</option>
                  {provinceOptions.map((item) => (
                    <option key={item.code} value={item.code}>
                      {item.code} — {item.nameTh}
                    </option>
                  ))}
                </select>
              </div>

              <div className="min-w-0">
                <label
                  htmlFor={fromInputId}
                  className="mb-1 block text-xs font-medium text-[#0F292E]"
                >
                  Survey date from
                </label>
                <input
                  id={fromInputId}
                  name="from"
                  type="date"
                  value={draftFilters.from}
                  aria-invalid={Boolean(visibleValidationError)}
                  aria-describedby={visibleValidationError ? filterErrorId : undefined}
                  onChange={(event) => {
                    setDraftFilters((prev) => ({ ...prev, from: event.target.value }));
                    setFormError(null);
                  }}
                  className="w-full rounded-lg border border-[#CFDDE0] bg-white px-2.5 py-2 text-xs text-[#0F292E] focus-visible:border-[#0D6E6E] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#0D6E6E]"
                />
              </div>

              <div className="min-w-0">
                <label
                  htmlFor={toInputId}
                  className="mb-1 block text-xs font-medium text-[#0F292E]"
                >
                  Survey date to
                </label>
                <input
                  id={toInputId}
                  name="to"
                  type="date"
                  value={draftFilters.to}
                  aria-invalid={Boolean(visibleValidationError)}
                  aria-describedby={visibleValidationError ? filterErrorId : undefined}
                  onChange={(event) => {
                    setDraftFilters((prev) => ({ ...prev, to: event.target.value }));
                    setFormError(null);
                  }}
                  className="w-full rounded-lg border border-[#CFDDE0] bg-white px-2.5 py-2 text-xs text-[#0F292E] focus-visible:border-[#0D6E6E] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#0D6E6E]"
                />
              </div>

              <div className="flex flex-wrap items-end gap-2">
                <button
                  type="submit"
                  className="rounded-lg bg-[#0D6E6E] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#095252] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0D6E6E]"
                >
                  Apply filters
                </button>
                {hasAnyFilter && (
                  <button
                    type="button"
                    onClick={handleResetFilters}
                    className="rounded-lg border border-[#CFDDE0] bg-white px-3 py-2 text-xs font-medium text-[#0F292E] transition-colors hover:bg-[#EDF4F5] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0D6E6E]"
                  >
                    Reset filters
                  </button>
                )}
              </div>
            </div>

            {visibleValidationError && (
              <p
                id={filterErrorId}
                role="alert"
                className="rounded-lg border border-[#E5B8AF] bg-[#FFF8F6] px-3 py-2 text-xs font-medium text-[#5E1E11]"
              >
                {visibleValidationError}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2ECEE] pt-2.5 text-xs text-[#436066]">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <span>
                  <strong className="font-medium text-[#0F292E]">Province scope:</strong>{" "}
                  {activeProvinceLabel}
                </span>
                <span className="tabular-nums">
                  <strong className="font-medium text-[#0F292E]">Survey period:</strong>{" "}
                  {activePeriod
                    ? `${activePeriod.from} to ${activePeriod.to}`
                    : "Default last 12 calendar months (Asia/Bangkok)"}
                </span>
              </div>
              <span>
                Dates filter Survey count &amp; Monthly cover trend only; Site status stays current.
              </span>
            </div>
          </form>
        </section>

        {!urlAllValid ? (
          <div
            role="status"
            className="rounded-xl border border-[#E5B8AF] bg-[#FFF8F6] p-4 text-xs text-[#5E1E11]"
          >
            Fix or reset the invalid URL filters above to load date-scoped Survey metrics.
          </div>
        ) : (
          <DashboardSummary
            status={getQueryStatus(summaryQuery)}
            data={summaryQuery.data ?? null}
            error={getQueryErrorMessage(summaryQuery.error)}
            onRetry={() => void summaryQuery.refetch()}
          />
        )}

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {urlProvinceValid ? (
            <SiteStatusChart
              status={getQueryStatus(siteStatusQuery)}
              data={siteStatusQuery.data ?? null}
              error={getQueryErrorMessage(siteStatusQuery.error)}
              onRetry={() => void siteStatusQuery.refetch()}
            />
          ) : (
            <section
              aria-label="Current Site status"
              className="rounded-xl border border-[#E5B8AF] bg-[#FFF8F6] p-4 text-xs text-[#5E1E11]"
            >
              Fix or reset the invalid Province filter to view current Site status.
            </section>
          )}

          {urlAllValid ? (
            <SurveyTrendChart
              status={getQueryStatus(surveyTrendsQuery)}
              data={surveyTrendsQuery.data ?? null}
              error={getQueryErrorMessage(surveyTrendsQuery.error)}
              onRetry={() => void surveyTrendsQuery.refetch()}
            />
          ) : (
            <section
              aria-label="Monthly cover trend"
              className="rounded-xl border border-[#E5B8AF] bg-[#FFF8F6] p-4 text-xs text-[#5E1E11]"
            >
              Fix or reset the invalid filters above to view Monthly cover trend.
            </section>
          )}
        </div>

        {urlProvinceValid ? (
          <ProvinceStats
            status={getQueryStatus(provincesTableQuery)}
            data={provincesTableQuery.data ?? null}
            error={getQueryErrorMessage(provincesTableQuery.error)}
            onRetry={() => void provincesTableQuery.refetch()}
          />
        ) : (
          <section
            aria-label="Province breakdown"
            className="rounded-xl border border-[#E5B8AF] bg-[#FFF8F6] p-4 text-xs text-[#5E1E11]"
          >
            Fix or reset the invalid Province filter to view Province breakdown.
          </section>
        )}
      </main>
    </div>
  );
}
