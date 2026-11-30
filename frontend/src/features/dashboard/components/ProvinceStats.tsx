"use client";

import type { DashboardProvincesResponse } from "../schema";
import {
  DashboardErrorCard,
  DashboardLoadingCard,
  type DashboardPanelStatus,
} from "./DashboardSectionState";

export interface ProvinceStatsProps {
  status: DashboardPanelStatus;
  data: DashboardProvincesResponse | null;
  error: string | null;
  onRetry: () => void;
}

const COUNT_FORMATTER = new Intl.NumberFormat("en-US");
const AREA_FORMATTER = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** Displays current active Site count and Sum of Site areas per Province. */
export function ProvinceStats({
  status,
  data,
  error,
  onRetry,
}: ProvinceStatsProps) {
  const provinces = data?.provinces ?? [];

  return (
    <section
      aria-labelledby="province-stats-heading"
      className="rounded-xl border border-[#CFDDE0] bg-white p-4 shadow-xs"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 id="province-stats-heading" className="text-sm font-semibold text-[#0F292E]">
            Province breakdown
          </h2>
          <p className="mt-0.5 text-xs text-[#436066]">
            Current active Sites and Sum of Site areas ordered by Province code (includes 0-Site Provinces)
          </p>
        </div>
        {status === "ready" && (
          <span className="rounded-full bg-[#E8F4F4] px-2 py-0.5 text-[11px] font-medium text-[#0A5858] tabular-nums">
            {COUNT_FORMATTER.format(provinces.length)}{" "}
            {provinces.length === 1 ? "Province" : "Provinces"}
          </span>
        )}
      </div>

      <div className="mt-3">
        {status === "loading" && (
          <DashboardLoadingCard label="Loading Province breakdown…" />
        )}

        {status === "error" && (
          <DashboardErrorCard
            title="Unable to load Province breakdown"
            message={error ?? "Province breakdown request failed."}
            onRetry={onRetry}
          />
        )}

        {status === "ready" && provinces.length === 0 && (
          <div
            role="status"
            className="rounded-lg border border-[#E2ECEE] bg-[#FAFCFC] p-3 text-xs text-[#436066]"
          >
            No provinces match the active filter.
          </div>
        )}

        {status === "ready" && provinces.length > 0 && (
          <div className="max-h-80 overflow-auto rounded-lg border border-[#E2ECEE]" tabIndex={0}>
            <table className="w-full min-w-[320px] border-collapse text-left text-xs">
              <caption className="sr-only">
                Active Sites and Sum of Site areas by Province
              </caption>
              <thead className="sticky top-0 bg-[#FAFCFC] text-[#436066]">
                <tr className="border-b border-[#CFDDE0]">
                  <th scope="col" className="px-3 py-2 font-medium">
                    Code
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    Province
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">
                    Active Sites
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">
                    Sum of Site areas (rai)
                  </th>
                </tr>
              </thead>
              <tbody>
                {provinces.map((province) => (
                  <tr
                    key={province.code}
                    className="border-b border-[#F0F5F6] last:border-b-0 hover:bg-[#F7FBFB]"
                  >
                    <td className="px-3 py-2 font-medium text-[#0F292E] tabular-nums">
                      {province.code}
                    </td>
                    <td className="px-3 py-2 text-[#0F292E]">{province.nameTh}</td>
                    <td className="px-3 py-2 text-right font-medium text-[#0F292E] tabular-nums">
                      {COUNT_FORMATTER.format(province.activeSites)}
                    </td>
                    <td className="px-3 py-2 text-right font-medium text-[#0F292E] tabular-nums">
                      {AREA_FORMATTER.format(province.totalAreaRai)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
