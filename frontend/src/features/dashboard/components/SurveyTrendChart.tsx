"use client";

import type {
  DashboardSurveyTrendMonth,
  DashboardSurveyTrendsResponse,
} from "../schema";
import {
  DashboardErrorCard,
  DashboardLoadingCard,
  type DashboardPanelStatus,
} from "./DashboardSectionState";

export interface SurveyTrendChartProps {
  status: DashboardPanelStatus;
  data: DashboardSurveyTrendsResponse | null;
  error: string | null;
  onRetry: () => void;
}

export interface TrendSegmentPoint extends DashboardSurveyTrendMonth {
  index: number;
  averageCoverPercent: number;
}

const COVER_FORMATTER = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const COUNT_FORMATTER = new Intl.NumberFormat("en-US");

/**
 * Splits a continuous monthly series into contiguous segments whenever
 * averageCoverPercent is null so the chart never interpolates across empty months.
 */
export function buildTrendSegments(
  months: readonly DashboardSurveyTrendMonth[],
): TrendSegmentPoint[][] {
  const segments: TrendSegmentPoint[][] = [];
  let current: TrendSegmentPoint[] = [];

  for (let index = 0; index < months.length; index += 1) {
    const item = months[index]!;
    if (item.averageCoverPercent === null) {
      if (current.length > 0) {
        segments.push(current);
        current = [];
      }
      continue;
    }
    current.push({
      ...item,
      index,
      averageCoverPercent: item.averageCoverPercent,
    });
  }

  if (current.length > 0) {
    segments.push(current);
  }
  return segments;
}

function selectTickIndices(length: number): number[] {
  if (length <= 0) return [];
  if (length <= 6) return Array.from({ length }, (_, index) => index);
  const maxTicks = 5;
  const indices = new Set<number>([0, length - 1]);
  for (let step = 1; step < maxTicks; step += 1) {
    indices.add(Math.round((step * (length - 1)) / maxTicks));
  }
  return Array.from(indices).sort((a, b) => a - b);
}

/** Displays Monthly cover trend with explicit gaps for months without Surveys. */
export function SurveyTrendChart({
  status,
  data,
  error,
  onRetry,
}: SurveyTrendChartProps) {
  const months = data?.months ?? [];
  const totalSamples = months.reduce((sum, item) => sum + item.surveyCount, 0);
  const segments = buildTrendSegments(months);

  const svgWidth = 640;
  const svgHeight = 230;
  const padLeft = 44;
  const padRight = 20;
  const padTop = 18;
  const padBottom = 34;
  const plotWidth = svgWidth - padLeft - padRight;
  const plotHeight = svgHeight - padTop - padBottom;

  const getX = (index: number) =>
    months.length <= 1
      ? padLeft + plotWidth / 2
      : padLeft + (index / (months.length - 1)) * plotWidth;
  const getY = (cover: number) =>
    padTop + ((100 - Math.max(0, Math.min(100, cover))) / 100) * plotHeight;

  const tickIndices = selectTickIndices(months.length);

  return (
    <section
      aria-labelledby="survey-trend-heading"
      className="flex flex-col rounded-xl border border-[#C6DCE6] bg-white p-4 shadow-xs"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 id="survey-trend-heading" className="text-sm font-semibold text-[#0F292E]">
            Monthly cover trend
          </h2>
          <p className="mt-0.5 text-xs text-[#345463]">
            Mean Survey cover per calendar month (binned by surveyed_on; gaps mark months with 0 Surveys)
          </p>
        </div>
        {status === "ready" && data && (
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="rounded-full bg-[#E4F0F6] px-2 py-0.5 font-medium text-[#1D4E68] tabular-nums">
              {COUNT_FORMATTER.format(totalSamples)}{" "}
              {totalSamples === 1 ? "survey" : "surveys"}
            </span>
            <span className="rounded-full border border-[#C6DCE6] bg-[#F7FBFD] px-2 py-0.5 font-medium text-[#345463] tabular-nums">
              {data.surveyPeriod.from} to {data.surveyPeriod.to}
            </span>
          </div>
        )}
      </div>

      <div className="mt-3 flex-1">
        {status === "loading" && (
          <DashboardLoadingCard label="Loading Monthly cover trend…" />
        )}

        {status === "error" && (
          <DashboardErrorCard
            title="Unable to load Monthly cover trend"
            message={error ?? "Survey trends request failed."}
            onRetry={onRetry}
          />
        )}

        {status === "ready" && data && totalSamples === 0 && (
          <div
            role="status"
            className="rounded-lg border border-[#E2ECEE] bg-[#FAFCFC] p-3 text-xs text-[#436066]"
          >
            No surveys recorded in {data.surveyPeriod.from} to {data.surveyPeriod.to} for the active Province filter.
          </div>
        )}

        {status === "ready" && data && totalSamples > 0 && (
          <div className="space-y-3">
            <svg
              role="img"
              aria-label={`Monthly cover trend from ${data.surveyPeriod.from} to ${data.surveyPeriod.to} across ${totalSamples} surveys`}
              viewBox={`0 0 ${svgWidth} ${svgHeight}`}
              className="h-auto w-full"
            >
              <title>Monthly cover trend</title>
              <desc>
                Mean Survey cover percentage per month from {data.surveyPeriod.from} to{" "}
                {data.surveyPeriod.to}. Months with no surveys are left blank.
              </desc>

              {[0, 25, 50, 75, 100].map((tick) => {
                const y = getY(tick);
                return (
                  <g key={tick}>
                    <line
                      x1={padLeft}
                      y1={y}
                      x2={svgWidth - padRight}
                      y2={y}
                      stroke="#E2ECEE"
                      strokeWidth={1}
                    />
                    <text
                      x={padLeft - 6}
                      y={y + 4}
                      textAnchor="end"
                      fontSize="11"
                      fill="#436066"
                    >
                      {tick}%
                    </text>
                  </g>
                );
              })}

              {months.map((item, index) =>
                item.averageCoverPercent === null ? (
                  <line
                    key={`gap-${item.month}`}
                    x1={getX(index)}
                    y1={padTop + plotHeight - 4}
                    x2={getX(index)}
                    y2={padTop + plotHeight + 2}
                    stroke="#9EB5BA"
                    strokeWidth={1.5}
                  />
                ) : null,
              )}

              {segments.map((segment) => {
                if (segment.length < 2) return null;
                const d = segment
                  .map(
                    (point, idx) =>
                      `${idx === 0 ? "M" : "L"} ${getX(point.index).toFixed(2)} ${getY(point.averageCoverPercent).toFixed(2)}`,
                  )
                  .join(" ");
                return (
                  <path
                    key={`segment-${segment[0]!.month}`}
                    data-trend-segment="true"
                    d={d}
                    fill="none"
                    stroke="#0D6E6E"
                    strokeWidth={2.5}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                );
              })}

              {segments.flatMap((segment) =>
                segment.map((point) => (
                  <circle
                    key={`point-${point.month}`}
                    data-trend-point="true"
                    cx={getX(point.index)}
                    cy={getY(point.averageCoverPercent)}
                    r={4}
                    fill="#0B6E4F"
                    stroke="#FFFFFF"
                    strokeWidth={1.5}
                  >
                    <title>
                      {`${point.month}: ${COVER_FORMATTER.format(point.averageCoverPercent)}% (${point.surveyCount} ${point.surveyCount === 1 ? "survey" : "surveys"})`}
                    </title>
                  </circle>
                )),
              )}

              {tickIndices.map((index) => {
                const monthLabel = months[index]?.month ?? "";
                const anchor =
                  index === 0
                    ? "start"
                    : index === months.length - 1
                      ? "end"
                      : "middle";
                return (
                  <text
                    key={`tick-${monthLabel}`}
                    x={getX(index)}
                    y={svgHeight - 10}
                    textAnchor={anchor}
                    fontSize="11"
                    fill="#436066"
                  >
                    {monthLabel}
                  </text>
                );
              })}
            </svg>

            <div className="max-h-52 overflow-auto rounded-lg border border-[#E2ECEE]" tabIndex={0}>
              <table className="w-full border-collapse text-left text-xs">
                <caption className="sr-only">
                  Monthly cover trend values and sample counts
                </caption>
                <thead className="sticky top-0 bg-[#FAFCFC] text-[#436066]">
                  <tr className="border-b border-[#CFDDE0]">
                    <th scope="col" className="px-3 py-1.5 font-medium">
                      Month
                    </th>
                    <th scope="col" className="px-3 py-1.5 text-right font-medium">
                      Mean cover (%)
                    </th>
                    <th scope="col" className="px-3 py-1.5 text-right font-medium">
                      Samples
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {months.map((item) => (
                    <tr
                      key={item.month}
                      className="border-b border-[#F0F5F6] last:border-b-0"
                    >
                      <td className="px-3 py-1.5 font-medium text-[#0F292E] tabular-nums">
                        {item.month}
                      </td>
                      <td className="px-3 py-1.5 text-right text-[#0F292E] tabular-nums">
                        {item.averageCoverPercent === null
                          ? "No surveys"
                          : `${COVER_FORMATTER.format(item.averageCoverPercent)}%`}
                      </td>
                      <td className="px-3 py-1.5 text-right text-[#436066] tabular-nums">
                        {COUNT_FORMATTER.format(item.surveyCount)}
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
