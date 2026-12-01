"use client";

import type { DashboardSummary as DashboardSummaryData } from "../schema";
import {
  DashboardErrorCard,
  DashboardLoadingCard,
  type DashboardPanelStatus,
} from "./DashboardSectionState";

export interface DashboardSummaryProps {
  status: DashboardPanelStatus;
  data: DashboardSummaryData | null;
  error: string | null;
  onRetry: () => void;
}

const COUNT_FORMATTER = new Intl.NumberFormat("en-US");
const AREA_FORMATTER = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** Displays current active Site totals alongside date-scoped Survey counts. */
export function DashboardSummary({
  status,
  data,
  error,
  onRetry,
}: DashboardSummaryProps) {
  return (
    <section aria-labelledby="dashboard-summary-heading" className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="dashboard-summary-heading" className="text-sm font-semibold text-[#0F292E]">
          Monitoring overview
        </h2>
        <p className="text-xs text-[#436066]">
          Current active Sites (Province-filtered) vs. date-filtered Surveys
        </p>
      </div>

      {status === "loading" && (
        <DashboardLoadingCard label="Loading monitoring summary…" />
      )}

      {status === "error" && (
        <DashboardErrorCard
          title="Unable to load summary metrics"
          message={error ?? "Summary request failed."}
          onRetry={onRetry}
        />
      )}

      {status === "ready" && data && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <article className="rounded-xl border border-[#CFDDE0] bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-medium text-[#436066]">Active Sites</h3>
              <span className="rounded-full bg-[#E8F4F4] px-2 py-0.5 text-[11px] font-medium text-[#0A5858]">
                Current
              </span>
            </div>
            <p className="mt-2 text-2xl font-semibold tracking-tight text-[#0F292E] tabular-nums">
              {COUNT_FORMATTER.format(data.activeSites)}
            </p>
            <p className="mt-1 text-xs text-[#436066]">
              Non-retired Sites under active Province filter
            </p>
          </article>

          <article className="rounded-xl border border-[#CFDDE0] bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-medium text-[#436066]">Sum of Site areas</h3>
              <span className="rounded-full bg-[#E8F4F4] px-2 py-0.5 text-[11px] font-medium text-[#0A5858]">
                Current
              </span>
            </div>
            <p className="mt-2 text-2xl font-semibold tracking-tight text-[#0F292E] tabular-nums">
              {AREA_FORMATTER.format(data.totalAreaRai)} rai
            </p>
            <p className="mt-1 text-xs text-[#436066]">
              Sum of stored Site areas (Sites may overlap)
            </p>
          </article>

          <article className="rounded-xl border border-[#C6DCE6] bg-[#F7FBFD] p-4 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-medium text-[#345463]">Surveys in period</h3>
              <span className="rounded-full bg-[#E4F0F6] px-2 py-0.5 text-[11px] font-medium text-[#1D4E68]">
                Date-filtered
              </span>
            </div>
            <p className="mt-2 text-2xl font-semibold tracking-tight text-[#0F292E] tabular-nums">
              {COUNT_FORMATTER.format(data.surveyCount)}
            </p>
            <p className="mt-1 text-xs text-[#345463] tabular-nums">
              Survey period: {data.surveyPeriod.from} to {data.surveyPeriod.to}
            </p>
          </article>
        </div>
      )}
    </section>
  );
}
