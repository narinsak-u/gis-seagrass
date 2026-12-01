"use client";

import { getSiteStatusMeta, SITE_STATUS_VALUES } from "@/src/features/sites/status";
import type { DashboardSiteStatusResponse } from "../schema";
import {
  DashboardErrorCard,
  DashboardLoadingCard,
  type DashboardPanelStatus,
} from "./DashboardSectionState";

export interface SiteStatusChartProps {
  status: DashboardPanelStatus;
  data: DashboardSiteStatusResponse | null;
  error: string | null;
  onRetry: () => void;
}

const COUNT_FORMATTER = new Intl.NumberFormat("en-US");

/** Renders current Site status counts via an accessible SVG bar chart and textual table. */
export function SiteStatusChart({
  status,
  data,
  error,
  onRetry,
}: SiteStatusChartProps) {
  const countsByStatus = new Map(
    (data?.statuses ?? []).map((item) => [item.status, item.count]),
  );
  const rows = SITE_STATUS_VALUES.map((value) => {
    const meta = getSiteStatusMeta(value);
    const count = countsByStatus.get(value) ?? 0;
    return { meta, count };
  });
  const totalSites = rows.reduce((sum, row) => sum + row.count, 0);
  const maxCount = Math.max(1, ...rows.map((row) => row.count));

  const svgWidth = 420;
  const rowHeight = 32;
  const labelWidth = 104;
  const countWidth = 64;
  const barMaxWidth = svgWidth - labelWidth - countWidth - 16;
  const svgHeight = rows.length * rowHeight + 12;

  return (
    <section
      aria-labelledby="site-status-heading"
      className="flex flex-col rounded-xl border border-[#CFDDE0] bg-white p-4 shadow-xs"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 id="site-status-heading" className="text-sm font-semibold text-[#0F292E]">
            Current Site status
          </h2>
          <p className="mt-0.5 text-xs text-[#436066]">
            All-time distribution across active Sites (Province-filtered; unaffected by Survey dates)
          </p>
        </div>
        <span className="rounded-full bg-[#E8F4F4] px-2 py-0.5 text-[11px] font-medium text-[#0A5858] tabular-nums">
          {COUNT_FORMATTER.format(totalSites)} {totalSites === 1 ? "Site" : "Sites"}
        </span>
      </div>

      <div className="mt-3 flex-1">
        {status === "loading" && (
          <DashboardLoadingCard label="Loading current Site status…" />
        )}

        {status === "error" && (
          <DashboardErrorCard
            title="Unable to load Site status"
            message={error ?? "Site status request failed."}
            onRetry={onRetry}
          />
        )}

        {status === "ready" && totalSites === 0 && (
          <div
            role="status"
            className="rounded-lg border border-[#E2ECEE] bg-[#FAFCFC] p-3 text-xs text-[#436066]"
          >
            No active Sites match the selected Province filter.
          </div>
        )}

        {status === "ready" && totalSites > 0 && (
          <div className="space-y-3">
            <svg
              role="img"
              aria-label={`Current Site status distribution across ${totalSites} active Sites`}
              viewBox={`0 0 ${svgWidth} ${svgHeight}`}
              className="h-auto w-full"
            >
              <title>Current Site status distribution</title>
              <desc>
                {rows
                  .map((row) => `${row.meta.label}: ${row.count} Sites`)
                  .join(", ")}
              </desc>
              {rows.map((row, index) => {
                const y = 8 + index * rowHeight;
                const barWidth =
                  row.count > 0 ? Math.max(4, (row.count / maxCount) * barMaxWidth) : 0;
                const percent = Math.round((row.count / totalSites) * 100);
                return (
                  <g key={row.meta.value} transform={`translate(0, ${y})`}>
                    <text
                      x={0}
                      y={16}
                      fontSize="12"
                      fontWeight="500"
                      fill="#0F292E"
                    >
                      {row.meta.label}
                    </text>
                    <rect
                      x={labelWidth}
                      y={4}
                      width={barMaxWidth}
                      height={16}
                      rx={4}
                      fill="#EEF4F5"
                    />
                    {barWidth > 0 && (
                      <rect
                        x={labelWidth}
                        y={4}
                        width={barWidth}
                        height={16}
                        rx={4}
                        fill={row.meta.fillColor}
                        stroke={row.meta.strokeColor}
                        strokeWidth={row.meta.isNeutral ? 1 : 0}
                      />
                    )}
                    <text
                      x={svgWidth - 4}
                      y={16}
                      textAnchor="end"
                      fontSize="12"
                      fill="#436066"
                    >
                      {row.count} ({percent}%)
                    </text>
                  </g>
                );
              })}
            </svg>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <caption className="sr-only">
                  Current Site status counts and cover thresholds
                </caption>
                <thead>
                  <tr className="border-b border-[#E2ECEE] text-[#436066]">
                    <th scope="col" className="py-1.5 pr-2 font-medium">
                      Status
                    </th>
                    <th scope="col" className="py-1.5 pr-2 font-medium">
                      Criteria
                    </th>
                    <th scope="col" className="py-1.5 text-right font-medium">
                      Sites
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(({ meta, count }) => (
                    <tr key={meta.value} className="border-b border-[#F0F5F6] last:border-b-0">
                      <td className="py-1.5 pr-2 font-medium text-[#0F292E]">
                        <span className="inline-flex items-center gap-1.5">
                          <span
                            aria-hidden="true"
                            className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                              meta.isNeutral ? "border border-dashed" : ""
                            }`}
                            style={{
                              backgroundColor: meta.fillColor,
                              borderColor: meta.strokeColor,
                            }}
                          />
                          {meta.label}
                        </span>
                      </td>
                      <td className="py-1.5 pr-2 text-[#436066]">{meta.description}</td>
                      <td className="py-1.5 text-right font-medium text-[#0F292E] tabular-nums">
                        {COUNT_FORMATTER.format(count)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
