"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useAuthStore, type CurrentUser } from "@/src/features/auth/auth-store";
import {
  executeExportDownload,
  EXPORT_LABELS,
  type ExportKind,
} from "../export-workflow";

export interface ExportFeedback {
  tone: "error" | "info" | "success";
  message: string;
}

export interface ExportActionsProps {
  province: string;
  provinceLabel: string;
  from: string;
  to: string;
  provinceValid?: boolean;
  dateRangeValid?: boolean;
}

export interface ExportActionsViewProps extends ExportActionsProps {
  provinceValid: boolean;
  dateRangeValid: boolean;
  isAuthenticated: boolean;
  userRole: CurrentUser["role"] | null;
  activeExport: ExportKind | null;
  feedback: ExportFeedback | null;
  onExport: (kind: ExportKind) => void;
}

function DownloadIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      className="h-3.5 w-3.5 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
    >
      <path d="M8 2.5v7.5m0 0-3-3m3 3 3-3" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M3 12.5h10" strokeLinecap="round" />
    </svg>
  );
}

function SpinnerIcon() {
  return (
    <span
      aria-hidden="true"
      className="h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-2 border-current/30 border-t-current"
    />
  );
}

/** Presentational export controls displaying active scope, explicit caps, and honest status. */
export function ExportActionsView({
  province,
  provinceLabel,
  from,
  to,
  provinceValid,
  dateRangeValid,
  isAuthenticated,
  userRole,
  activeExport,
  feedback,
  onExport,
}: ExportActionsViewProps) {
  const geoJsonGuidanceId = useId();
  const hasProvince = provinceValid && province.trim().length > 0;
  const hasDateRange = dateRangeValid && from.trim().length > 0 && to.trim().length > 0;
  const isBusy = activeExport !== null;

  const sitesCsvDisabled = isBusy || !provinceValid;
  const surveysCsvDisabled = isBusy || !provinceValid || !dateRangeValid;
  const sitesGeoJsonDisabled = isBusy || !hasProvince;

  const dateScopeLabel = hasDateRange ? `${from} to ${to}` : "All dates";

  return (
    <div
      data-testid="export-actions"
      className="rounded-xl border border-[#CFDDE0] bg-white p-4 shadow-xs"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold tracking-tight text-[#0F292E]">
            Data exports
          </h2>
          <p className="mt-0.5 text-xs text-[#436066]">
            Download bounded datasets matching the active dashboard filters.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#436066]">
          <span>
            <strong className="font-medium text-[#0F292E]">Province:</strong>{" "}
            {provinceValid ? provinceLabel : "Invalid Province filter"}
          </span>
          <span className="tabular-nums">
            <strong className="font-medium text-[#0F292E]">Surveys CSV dates:</strong>{" "}
            {dateRangeValid ? dateScopeLabel : "Invalid date range"}
          </span>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="flex flex-col justify-between gap-2 rounded-lg border border-[#E2ECEE] bg-[#FAFCFC] p-3">
          <div>
            <p className="text-xs font-semibold text-[#0F292E]">Sites CSV</p>
            <p className="mt-0.5 text-[11px] text-[#436066]">
              Public · max 10,000 rows · active Sites
            </p>
          </div>
          <button
            type="button"
            data-export-kind="sites-csv"
            disabled={sitesCsvDisabled}
            aria-busy={activeExport === "sites-csv" ? "true" : undefined}
            onClick={() => onExport("sites-csv")}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#CFDDE0] bg-white px-3 py-2 text-xs font-semibold text-[#0F292E] transition-colors hover:bg-[#EDF4F5] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0D6E6E] disabled:cursor-not-allowed disabled:opacity-55"
          >
            {activeExport === "sites-csv" ? <SpinnerIcon /> : <DownloadIcon />}
            <span>
              {activeExport === "sites-csv" ? "Downloading Sites CSV…" : "Sites CSV"}
            </span>
          </button>
        </div>

        <div className="flex flex-col justify-between gap-2 rounded-lg border border-[#E2ECEE] bg-[#FAFCFC] p-3">
          <div>
            <p className="text-xs font-semibold text-[#0F292E]">Surveys CSV</p>
            <p className="mt-0.5 text-[11px] text-[#436066]">
              {isAuthenticated
                ? `Protected (${userRole}) · max 10,000 rows`
                : "Requires sign-in · max 10,000 rows"}
            </p>
          </div>
          <button
            type="button"
            data-export-kind="surveys-csv"
            disabled={surveysCsvDisabled}
            aria-busy={activeExport === "surveys-csv" ? "true" : undefined}
            onClick={() => onExport("surveys-csv")}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#0D6E6E] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#095252] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0D6E6E] disabled:cursor-not-allowed disabled:opacity-55"
          >
            {activeExport === "surveys-csv" ? <SpinnerIcon /> : <DownloadIcon />}
            <span>
              {activeExport === "surveys-csv"
                ? "Downloading Surveys CSV…"
                : "Surveys CSV"}
            </span>
          </button>
        </div>

        <div className="flex flex-col justify-between gap-2 rounded-lg border border-[#E2ECEE] bg-[#FAFCFC] p-3">
          <div>
            <p className="text-xs font-semibold text-[#0F292E]">Sites GeoJSON</p>
            <p className="mt-0.5 text-[11px] text-[#436066]">
              {hasProvince
                ? `Public · max 2,000 Sites · ${provinceLabel}`
                : "Public · max 2,000 Sites"}
            </p>
            {!hasProvince && (
              <p
                id={geoJsonGuidanceId}
                data-testid="geojson-province-guidance"
                className="mt-1 text-[11px] leading-snug text-[#5A4212]"
              >
                Select a Province filter to export Sites GeoJSON (max 2,000 Sites).
              </p>
            )}
          </div>
          <button
            type="button"
            data-export-kind="sites-geojson"
            disabled={sitesGeoJsonDisabled}
            aria-busy={activeExport === "sites-geojson" ? "true" : undefined}
            aria-describedby={!hasProvince ? geoJsonGuidanceId : undefined}
            onClick={() => onExport("sites-geojson")}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#CFDDE0] bg-white px-3 py-2 text-xs font-semibold text-[#0F292E] transition-colors hover:bg-[#EDF4F5] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0D6E6E] disabled:cursor-not-allowed disabled:opacity-55"
          >
            {activeExport === "sites-geojson" ? <SpinnerIcon /> : <DownloadIcon />}
            <span>
              {activeExport === "sites-geojson"
                ? "Downloading Sites GeoJSON…"
                : "Sites GeoJSON"}
            </span>
          </button>
        </div>
      </div>

      {activeExport && (
        <div
          role="status"
          aria-live="polite"
          data-testid="export-pending-status"
          className="mt-3 flex items-center gap-2 rounded-lg border border-[#CFDDE0] bg-[#F4F8F9] px-3 py-2 text-xs text-[#0F292E]"
        >
          <SpinnerIcon />
          <span>Preparing {EXPORT_LABELS[activeExport]} download…</span>
        </div>
      )}

      {!activeExport && feedback && (
        <div
          role={feedback.tone === "error" ? "alert" : "status"}
          aria-live={feedback.tone === "error" ? undefined : "polite"}
          data-testid="export-feedback"
          className={
            feedback.tone === "error"
              ? "mt-3 rounded-lg border border-[#E5B8AF] bg-[#FFF8F6] px-3 py-2 text-xs font-medium text-[#5E1E11]"
              : feedback.tone === "success"
                ? "mt-3 rounded-lg border border-[#B7DFCE] bg-[#F2FBF7] px-3 py-2 text-xs font-medium text-[#0A583E]"
                : "mt-3 rounded-lg border border-[#CFDDE0] bg-[#F4F8F9] px-3 py-2 text-xs text-[#0F292E]"
          }
        >
          {feedback.message}
        </div>
      )}
    </div>
  );
}

/** Interactive export section connected to in-memory auth state and bounded Axios blob downloads. */
export function ExportActions({
  province,
  provinceLabel,
  from,
  to,
  provinceValid = true,
  dateRangeValid = true,
}: ExportActionsProps) {
  const token = useAuthStore((state) => state.token);
  const user = useAuthStore((state) => state.user);
  const sessionEpoch = useAuthStore((state) => state.sessionEpoch);
  const setSignInOpen = useAuthStore((state) => state.setSignInOpen);
  const handleUnauthorized = useAuthStore((state) => state.handleUnauthorized);

  const [activeExport, setActiveExport] = useState<ExportKind | null>(null);
  const [feedback, setFeedback] = useState<ExportFeedback | null>(null);

  const inFlightRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const prevTokenRef = useRef<string | null>(token);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, []);

  useEffect(() => {
    setFeedback(null);
  }, [province, from, to]);

  useEffect(() => {
    if (token && token !== prevTokenRef.current) {
      setFeedback(null);
    }
    prevTokenRef.current = token;
  }, [token]);

  async function handleExport(kind: ExportKind) {
    if (inFlightRef.current) return;
    if (!provinceValid || (kind === "surveys-csv" && !dateRangeValid)) return;

    const controller = new AbortController();
    abortRef.current = controller;
    inFlightRef.current = true;
    setActiveExport(kind);
    setFeedback(null);

    try {
      const outcome = await executeExportDownload({
        kind,
        filters: { province, from, to },
        token,
        sessionEpoch,
        signal: controller.signal,
        onRequireSignIn: () => setSignInOpen(true),
        onUnauthorized: handleUnauthorized,
      });

      if (outcome.status === "success") {
        setFeedback({ tone: "success", message: outcome.message });
      } else if (outcome.status === "auth_required") {
        setFeedback({ tone: "info", message: outcome.message });
      } else if (outcome.status === "unauthorized" || outcome.status === "error") {
        setFeedback({ tone: "error", message: outcome.message });
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      inFlightRef.current = false;
      setActiveExport(null);
    }
  }

  return (
    <ExportActionsView
      province={province}
      provinceLabel={provinceLabel}
      from={from}
      to={to}
      provinceValid={provinceValid}
      dateRangeValid={dateRangeValid}
      isAuthenticated={Boolean(token && user)}
      userRole={user?.role ?? null}
      activeExport={activeExport}
      feedback={feedback}
      onExport={(kind) => {
        void handleExport(kind);
      }}
    />
  );
}
