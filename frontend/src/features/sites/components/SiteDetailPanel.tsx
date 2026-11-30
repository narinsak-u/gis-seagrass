"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ApiClientError } from "@/src/lib/api";
import { useAuthStore } from "@/src/features/auth/auth-store";
import { dashboardQueryKeys } from "@/src/features/dashboard/hooks/dashboard-query";
import { renameSite, retireSite, updateSiteGeometry } from "../api";
import { fetchFreshSiteDetail, invalidateSiteQueries, siteQueryKeys } from "../hooks/site-detail-query";
import { siteNameSchema, siteWriteResponseSchema, type SiteWriteFeature } from "../schema";
import { getSiteStatusMeta } from "../status";
import { formatProvinceLabel, type ProvinceNameLookup } from "../filtering";
import type { SiteDetailState } from "../detail";
import type { SiteDetailFeature, SiteFeature, SiteGeometry } from "../types";
import type * as maplibregl from "maplibre-gl";
import { SiteBoundaryEditor } from "./SiteBoundaryEditor";
export interface SiteDetailPanelProps {
  selectedFeature: SiteFeature | null;
  detailState: SiteDetailState;
  provinceNames?: ProvinceNameLookup;
  getMap: () => maplibregl.Map | null;
  onBoundaryEditModeChange: (active: boolean) => void;
  onBoundarySaveStateChange: (saving: boolean) => void;
  boundaryEditingDisabled?: boolean;
  onClose: () => void;
  onRetry: () => void;
  /** Extension slot for Ticket 05 protected Survey history. */
  renderSurveyHistory?: (site: SiteDetailFeature) => ReactNode;
}

const AREA_FORMATTER = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 2,
});

const COVER_FORMATTER = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 1,
});

export function SiteDetailPanel({
  selectedFeature,
  detailState,
  provinceNames,
  getMap,
  onBoundaryEditModeChange,
  onBoundarySaveStateChange,
  boundaryEditingDisabled,
  onClose,
  onRetry,
  renderSurveyHistory,
}: SiteDetailPanelProps) {
  const token = useAuthStore((state) => state.token);
  const sessionEpoch = useAuthStore((state) => state.sessionEpoch);
  const role = useAuthStore((state) => state.user?.role);
  const handleUnauthorized = useAuthStore((state) => state.handleUnauthorized);
  const queryClient = useQueryClient();
  const requestId = useRef(0);
  const mutationPending = useRef(false);
  const selectedCode = detailState.selectedCode;
  const selectedCodeRef = useRef(selectedCode);
  selectedCodeRef.current = selectedCode;
  const [editorOpen, setEditorOpen] = useState(false);
  const [isLoadingEditor, setIsLoadingEditor] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isReloadingConflict, setIsReloadingConflict] = useState(false);
  const [isRetiring, setIsRetiring] = useState(false);
  const [editorName, setEditorName] = useState("");
  const [editorVersion, setEditorVersion] = useState<number | null>(null);
  const [editorError, setEditorError] = useState<string | null>(null);
  const [conflictSite, setConflictSite] = useState<SiteWriteFeature | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [retirementError, setRetirementError] = useState<string | null>(null);
  const [boundaryEditorOpen, setBoundaryEditorOpen] = useState(false);
  const [boundaryVersion, setBoundaryVersion] = useState<number | null>(null);
  const [boundaryConflict, setBoundaryConflict] = useState<{ geometry: SiteGeometry; version: number } | null>(null);
  const [boundaryConflictPending, setBoundaryConflictPending] = useState(false);
  const [boundaryError, setBoundaryError] = useState<string | null>(null);
  const [boundaryGeometry, setBoundaryGeometry] = useState<SiteGeometry | null>(null);
  useEffect(() => {
    requestId.current += 1;
    mutationPending.current = false;
    setEditorOpen(false);
    setBoundaryEditorOpen(false);
    setIsLoadingEditor(false);
    setIsSaving(false);
    setIsReloadingConflict(false);
    setEditorName("");
    setEditorVersion(null);
    setBoundaryVersion(null);
    setBoundaryConflict(null);
    setBoundaryError(null);
    setBoundaryGeometry(null);
    setBoundaryConflictPending(false);
    setSuccessMessage(null);
    setRetirementError(null);
    onBoundaryEditModeChange(false);
    onBoundarySaveStateChange(false);
  }, [selectedCode, token, sessionEpoch]);
  useEffect(() => {
    onBoundaryEditModeChange(boundaryEditorOpen);
  }, [boundaryEditorOpen, onBoundaryEditModeChange]);

  useEffect(() => () => {
    onBoundaryEditModeChange(false);
    onBoundarySaveStateChange(false);
  }, [onBoundaryEditModeChange, onBoundarySaveStateChange]);

  function isCurrentRequest(id: number, code: string, requestToken: string, epoch: number) {
    const session = useAuthStore.getState();
    return (
      requestId.current === id &&
      selectedCodeRef.current === code &&
      session.token === requestToken &&
      session.sessionEpoch === epoch
    );
  }

  async function openEditor() {
    const code = selectedCode;
    if (!code || role !== "admin" || !token || mutationPending.current) return;
    const id = ++requestId.current;
    const requestToken = token;
    const epoch = sessionEpoch;
    setEditorOpen(true);
    setIsLoadingEditor(true);
    setEditorError(null);
    setConflictSite(null);
    setSuccessMessage(null);
    try {
      const freshSite = await fetchFreshSiteDetail(queryClient, code);
      if (!isCurrentRequest(id, code, requestToken, epoch)) return;
      setEditorName(freshSite.properties.name);
      setEditorVersion(freshSite.properties.version);
    } catch (error) {
      if (!isCurrentRequest(id, code, requestToken, epoch)) return;
      setEditorError(error instanceof Error ? error.message : "Unable to load the latest Site name.");
    } finally {
      if (isCurrentRequest(id, code, requestToken, epoch)) setIsLoadingEditor(false);
    }
  }

  async function openBoundaryEditor() {
    const code = selectedCode;
    if (!code || role !== "admin" || !token || mutationPending.current) return;
    const id = ++requestId.current;
    const requestToken = token;
    const epoch = sessionEpoch;
    setEditorOpen(false);
    setBoundaryEditorOpen(true);
    onBoundaryEditModeChange(true);
    setBoundaryError(null);
    setSuccessMessage(null);
    try {
      const freshSite = await fetchFreshSiteDetail(queryClient, code);
      if (!isCurrentRequest(id, code, requestToken, epoch)) return;
      setBoundaryVersion(freshSite.properties.version);
      setBoundaryGeometry(freshSite.geometry);
      setBoundaryConflict(null);
      setBoundaryConflictPending(false);
    } catch (error) {
      if (!isCurrentRequest(id, code, requestToken, epoch)) return;
      setBoundaryError(error instanceof Error ? error.message : "Unable to load the latest Site boundary.");
    }
  }

  async function reloadBoundaryConflict() {
    const code = selectedCode;
    if (!code || !token || role !== "admin") return;
    const id = ++requestId.current;
    const requestToken = token;
    const epoch = sessionEpoch;
    setBoundaryError(null);
    try {
      const latest = await fetchFreshSiteDetail(queryClient, code);
      if (!isCurrentRequest(id, code, requestToken, epoch)) return;
      setBoundaryConflict({ geometry: latest.geometry, version: latest.properties.version });
      setBoundaryError("Site changed while you were editing. Inspect the latest boundary and choose how to continue.");
    } catch (error) {
      if (!isCurrentRequest(id, code, requestToken, epoch)) return;
      setBoundaryError(error instanceof Error ? error.message : "Unable to reload the current Site boundary.");
    }
  }

  function keepBoundaryDraft() {
    if (!boundaryConflict) return;
    setBoundaryVersion(boundaryConflict.version);
    setBoundaryConflict(null);
    setBoundaryConflictPending(false);
    setBoundaryError(null);
  }

  function useCurrentBoundary() {
    if (!boundaryConflict) return;
    setBoundaryVersion(boundaryConflict.version);
    setBoundaryGeometry(boundaryConflict.geometry);
    setBoundaryConflict(null);
    setBoundaryConflictPending(false);
    setBoundaryError(null);
  }

  async function saveBoundary(geometry: SiteGeometry) {
    const code = selectedCode;
    if (!code || role !== "admin" || !token || boundaryVersion === null || mutationPending.current) return;
    const id = ++requestId.current;
    const requestToken = token;
    const epoch = sessionEpoch;
    mutationPending.current = true;
    setIsSaving(true);
    onBoundarySaveStateChange(true);
    setBoundaryError(null);
    try {
      await updateSiteGeometry({ code, geometry, version: boundaryVersion, token: requestToken });
      const session = useAuthStore.getState();
      if (session.token !== requestToken || session.sessionEpoch !== epoch) return;
      await invalidateSiteQueries(queryClient, code);
      if (!isCurrentRequest(id, code, requestToken, epoch)) return;
      setBoundaryEditorOpen(false);
      onBoundaryEditModeChange(false);
      setBoundaryGeometry(null);
      setSuccessMessage("Site boundary saved.");
      setBoundaryConflictPending(false);
    } catch (error) {
      if (!isCurrentRequest(id, code, requestToken, epoch)) return;
      if (error instanceof ApiClientError && error.status === 401) {
        handleUnauthorized(error.message, requestToken, epoch);
        return;
      }
      if (error instanceof ApiClientError && error.status === 409 && error.code === "VERSION_CONFLICT") {
        setBoundaryError("Site changed while you were editing. Reloading the current boundary…");
        setBoundaryConflictPending(true);
        try {
          const latest = await fetchFreshSiteDetail(queryClient, code);
          if (!isCurrentRequest(id, code, requestToken, epoch)) return;
          setBoundaryConflict({ geometry: latest.geometry, version: latest.properties.version });
          setBoundaryError("Site changed while you were editing. Inspect the latest boundary and choose how to continue.");
        } catch (reloadError) {
          if (!isCurrentRequest(id, code, requestToken, epoch)) return;
          setBoundaryError(reloadError instanceof Error ? reloadError.message : "Unable to reload the current Site boundary.");
        }
      } else if (error instanceof ApiClientError && error.status === 403) {
        setBoundaryError("FORBIDDEN: your account cannot edit this Site boundary.");
      } else if (
        error instanceof ApiClientError &&
        ["INVALID_GEOMETRY", "OUTSIDE_COVERAGE", "SURVEYS_OUTSIDE"].includes(error.code)
      ) {
        setBoundaryError(`${error.code}: ${error.message}`);
      } else {
        setBoundaryError(error instanceof Error ? error.message : "Unable to save the Site boundary.");
      }
    } finally {
      if (requestId.current === id) {
        mutationPending.current = false;
        if (isCurrentRequest(id, code, requestToken, epoch)) setIsSaving(false);
        onBoundarySaveStateChange(false);
      }
    }
  }

  function cancelBoundaryEditor() {
    if (isSaving) return;
    requestId.current += 1;
    setBoundaryEditorOpen(false);
    onBoundaryEditModeChange(false);
    setBoundaryVersion(null);
    setBoundaryConflict(null);
    setBoundaryError(null);
    setBoundaryConflictPending(false);
    setBoundaryGeometry(null);
  }

  function dismissBoundaryEditor() {
    if (boundaryEditorOpen && isSaving) return;
    if (boundaryEditorOpen && !window.confirm("Discard boundary editing and close Site details?")) return;
    if (boundaryEditorOpen) cancelBoundaryEditor();
    onClose();
  }


  async function reloadConflictSite() {
    const code = selectedCode;
    if (!code || !token || role !== "admin") return;
    const id = ++requestId.current;
    const requestToken = token;
    const epoch = sessionEpoch;
    setIsReloadingConflict(true);
    setEditorError(null);
    try {
      const latest = await fetchFreshSiteDetail(queryClient, code);
      if (!isCurrentRequest(id, code, requestToken, epoch)) return;
      setEditorName(latest.properties.name);
      setEditorVersion(latest.properties.version);
      setConflictSite(null);
      setEditorError(null);
    } catch (error) {
      if (isCurrentRequest(id, code, requestToken, epoch)) {
        setEditorError(error instanceof Error ? error.message : "Unable to reload the current Site.");
      }
    } finally {
      if (isCurrentRequest(id, code, requestToken, epoch)) setIsReloadingConflict(false);
    }
  }

  async function saveRename(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = selectedCode;
    if (!code || role !== "admin" || !token || editorVersion === null || mutationPending.current) return;
    const parsedName = siteNameSchema.safeParse(editorName);
    if (!parsedName.success) {
      setEditorError(parsedName.error.issues[0]?.message ?? "Enter a Site name.");
      return;
    }
    const id = ++requestId.current;
    const requestToken = token;
    const epoch = sessionEpoch;
    mutationPending.current = true;
    setIsSaving(true);
    setEditorError(null);
    setConflictSite(null);
    try {
      await renameSite({
        code,
        name: parsedName.data,
        version: editorVersion,
        token: requestToken,
      });
      const session = useAuthStore.getState();
      if (session.token !== requestToken || session.sessionEpoch !== epoch) return;
      void invalidateSiteQueries(queryClient, code);
      if (!isCurrentRequest(id, code, requestToken, epoch)) return;
      setEditorOpen(false);
      setSuccessMessage("Site name saved.");
    } catch (error) {
      if (!isCurrentRequest(id, code, requestToken, epoch)) return;
      if (error instanceof ApiClientError && error.status === 401) {
        handleUnauthorized(error.message, requestToken, epoch);
        return;
      }
      if (error instanceof ApiClientError && error.code === "VERSION_CONFLICT") {
        const current = siteWriteResponseSchema.safeParse(error.details.current);
        setConflictSite(current.success && current.data.properties.code === code ? current.data : null);
        try {
          await fetchFreshSiteDetail(queryClient, code);
          if (!isCurrentRequest(id, code, requestToken, epoch)) return;
          setEditorError("Another admin changed this Site. Latest detail refreshed; your unsaved name is unchanged.");
        } catch {
          if (!isCurrentRequest(id, code, requestToken, epoch)) return;
          setEditorError("Another admin changed this Site. Inspect or reload the current version before saving again.");
        }
      } else if (error instanceof ApiClientError && error.status === 403) {
        setEditorError("Forbidden: your account cannot rename this Site.");
      } else {
        setEditorError(error instanceof Error ? error.message : "Unable to save the Site name. Try again.");
      }
    } finally {
      if (requestId.current === id) {
        mutationPending.current = false;
        if (isCurrentRequest(id, code, requestToken, epoch)) setIsSaving(false);
      }
    }
  }

  async function retireSelectedSite() {
    const code = selectedCode;
    if (!code || role !== "admin" || !token || mutationPending.current) return;
    if (!window.confirm(`Retire Site ${code}? It will be removed from active monitoring.`)) return;

    const id = ++requestId.current;
    const requestToken = token;
    const epoch = sessionEpoch;
    mutationPending.current = true;
    setIsRetiring(true);
    setRetirementError(null);
    try {
      await retireSite({ code, token: requestToken });
      const session = useAuthStore.getState();
      if (session.token !== requestToken || session.sessionEpoch !== epoch) return;
      queryClient.removeQueries({ queryKey: siteQueryKeys.detail(code), exact: true });
      void queryClient.invalidateQueries({ queryKey: ["sites", "viewport"] });
      void queryClient.invalidateQueries({ queryKey: dashboardQueryKeys.all });
      if (isCurrentRequest(id, code, requestToken, epoch)) onClose();
    } catch (error) {
      if (error instanceof ApiClientError && error.status === 401) {
        const session = useAuthStore.getState();
        if (session.token === requestToken && session.sessionEpoch === epoch) {
          handleUnauthorized(error.message, requestToken, epoch);
        }
        return;
      }
      if (!isCurrentRequest(id, code, requestToken, epoch)) return;
      if (error instanceof ApiClientError && error.status === 403) {
        setRetirementError("Forbidden: your account cannot retire this Site.");
      } else if (error instanceof ApiClientError && error.code === "SITE_HAS_SURVEYS") {
        setRetirementError(`This Site has linked Surveys and cannot be retired. ${error.message}`);
      } else {
        setRetirementError(error instanceof Error ? error.message : "Unable to retire this Site. Try again.");
      }
    } finally {
      if (requestId.current === id) {
        mutationPending.current = false;
        if (isCurrentRequest(id, code, requestToken, epoch)) setIsRetiring(false);
      }
    }
  }


  function cancelEditor() {
    if (isSaving || isLoadingEditor || isReloadingConflict) return;
    requestId.current += 1;
    setEditorOpen(false);
    setEditorError(null);
    setConflictSite(null);
  }

  function useConflictVersion() {
    if (!conflictSite) return;
    setEditorName(conflictSite.properties.name);
    setEditorVersion(conflictSite.properties.version);
    setConflictSite(null);
    setEditorError(null);
  }


  if (!detailState.selectedCode) {
    return null;
  }

  const detail = detailState.data;
  const displayProps = detail?.properties ?? selectedFeature?.properties ?? null;
  const statusMeta = displayProps
    ? getSiteStatusMeta(displayProps.siteStatus)
    : null;
  return (
    <section
      aria-label="Site detail"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          if (boundaryEditorOpen && isSaving) return;
          dismissBoundaryEditor();
        }
      }}
      className="order-first shrink-0 border-b border-[#CFDDE0] bg-white px-3.5 py-3 text-xs text-[#0F292E] sm:px-4 lg:order-last lg:max-h-[48%] lg:overflow-y-auto lg:border-t-2 lg:border-b-0 lg:border-t-[#0D6E6E]/30"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="truncate text-sm font-semibold text-[#0F292E]">
              {displayProps?.name ?? detailState.selectedCode}
            </h2>
            {statusMeta && (
              <span
                className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium"
                style={{
                  backgroundColor: statusMeta.badgeBg,
                  color: statusMeta.badgeText,
                }}
              >
                <span
                  aria-hidden="true"
                  className={`h-2 w-2 rounded-full ${
                    statusMeta.isNeutral ? "border border-dashed" : ""
                  }`}
                  style={{
                    backgroundColor: statusMeta.fillColor,
                    borderColor: statusMeta.strokeColor,
                  }}
                />
                {statusMeta.label}
              </span>
            )}
          </div>
          <p className="mt-0.5 text-[11px] text-[#436066]">
            Code: <span className="font-medium text-[#0F292E]">{detailState.selectedCode}</span>
          </p>
        </div>

          {role === "admin" && detail && !editorOpen && !boundaryEditorOpen && (
            <button
              type="button"
              onClick={openEditor}
              disabled={!token || isRetiring}
              className="mt-2 rounded-lg border border-[#0D6E6E]/40 bg-[#E7F1F2] px-2.5 py-1 text-xs font-semibold text-[#0D5555] hover:bg-[#D8E9EA] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0D6E6E]"
            >
              Edit Site
            </button>
          )}

          {role === "admin" && detail && !editorOpen && !boundaryEditorOpen && (
            <button
              type="button"
              onClick={openBoundaryEditor}
              disabled={!token || isRetiring || boundaryEditingDisabled}
              className="mt-2 rounded-lg border border-[#0D6E6E]/40 bg-[#E7F1F2] px-2.5 py-1 text-xs font-semibold text-[#0D5555] hover:bg-[#D8E9EA] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0D6E6E]"
              title={detail.geometry.type === "MultiPolygon" ? "All Polygon parts remain separate during editing." : undefined}
            >
              Edit boundary
            </button>
          )}

          {role === "admin" && detail && !editorOpen && !boundaryEditorOpen && (
            <button
              type="button"
              onClick={retireSelectedSite}
              disabled={!token || isRetiring || isSaving}
              className="mt-2 rounded-lg border border-[#8F2F1B]/35 bg-[#FFF8F6] px-2.5 py-1 text-xs font-semibold text-[#702313] hover:bg-[#FBE8E3] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8F2F1B]"
            >
              Retire Site
            </button>
          )}

        <button
          type="button"
          aria-label="Close site detail"
          onClick={dismissBoundaryEditor}
          disabled={boundaryEditorOpen && isSaving}
          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#CFDDE0] bg-[#FAFCFC] px-2.5 py-1 text-xs font-medium text-[#0F292E] transition-colors hover:bg-[#E7F1F2] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0D6E6E]"
        >
          <span>Close</span>
        </button>
      </div>



      {detailState.status === "loading" && (
        <div
          role="status"
          aria-live="polite"
          className="mt-3 flex items-center gap-2 rounded-lg border border-[#E2ECEE] bg-[#FAFCFC] px-3 py-2.5 text-[#436066]"
        >
          <span
            aria-hidden="true"
            className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-[#0D6E6E]/25 border-t-[#0D6E6E]"
          />
          <span>Loading site details…</span>
        </div>
      )}

      {detailState.status === "error" && detailState.error && (
        <div
          role="alert"
          className="mt-3 rounded-lg border border-[#E5B8AF] bg-[#FFF8F6] p-3 text-[#5E1E11]"
        >
          <p className="font-semibold">Unable to load site detail</p>
          <p className="mt-0.5 text-[#7A2D1D]">{detailState.error.message}</p>
          <button
            type="button"
            onClick={onRetry}
            className="mt-2 rounded-lg bg-[#8F2F1B] px-2.5 py-1 text-xs font-medium text-white transition-colors hover:bg-[#702313] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8F2F1B]"
          >
            Retry
          </button>
        </div>
      )}

      {detailState.status === "ready" && detail && (
        <div className="mt-3 space-y-3">
          <dl className="grid grid-cols-2 gap-x-3 gap-y-2 rounded-lg border border-[#E2ECEE] bg-[#FAFCFC] p-2.5">
            <div>
              <dt className="text-[11px] text-[#436066]">Province</dt>
              <dd className="mt-0.5 font-medium text-[#0F292E]">
                {formatProvinceLabel(detail.properties.province_code, provinceNames)}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] text-[#436066]">Area</dt>
              <dd className="mt-0.5 font-medium text-[#0F292E] tabular-nums">
                {AREA_FORMATTER.format(detail.properties.area_rai)} rai
              </dd>
            </div>
            <div>
              <dt className="text-[11px] text-[#436066]">Record version</dt>
              <dd className="mt-0.5 font-medium text-[#0F292E] tabular-nums">
                v{detail.properties.version}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] text-[#436066]">Assessment</dt>
              <dd className="mt-0.5 font-medium text-[#0F292E]">
                {getSiteStatusMeta(detail.properties.siteStatus).description}
              </dd>
            </div>
          </dl>

          <div className="rounded-lg border border-[#E2ECEE] bg-[#FAFCFC] p-2.5">
            <h3 className="text-xs font-semibold text-[#0F292E]">
              Latest survey
            </h3>

            {detail.properties.latest_survey ? (
              <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5">
                <div>
                  <dt className="text-[11px] text-[#436066]">Surveyed on</dt>
                  <dd className="mt-0.5 font-medium text-[#0F292E] tabular-nums">
                    {detail.properties.latest_survey.surveyed_on}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-[#436066]">Seagrass cover</dt>
                  <dd className="mt-0.5 font-medium text-[#0F292E] tabular-nums">
                    {COVER_FORMATTER.format(detail.properties.latest_survey.cover_percent)}%
                  </dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-[11px] text-[#436066]">Survey reference</dt>
                  <dd className="mt-0.5 font-medium text-[#0F292E]">
                    {detail.properties.latest_survey.survey_ref ?? "Not recorded"}
                  </dd>
                </div>
              </dl>
            ) : (
              <p
                data-testid="no-survey-data"
                className="mt-1.5 text-[#436066]"
              >
                No survey data recorded for this site yet.
              </p>
            )}
          </div>

          {renderSurveyHistory && (
            <div className="border-t border-[#E2ECEE] pt-3">
              {renderSurveyHistory(detail)}
            </div>
          )}
        </div>
      )}

      {retirementError && (
        <p role="alert" className="mt-3 rounded-lg border border-[#E5B8AF] bg-[#FFF8F6] p-2.5 text-[#5E1E11]">
          {retirementError}
        </p>
      )}

      {isRetiring && (
        <p role="status" aria-live="polite" className="mt-3 text-[#436066]">
          Retiring Site…
        </p>
      )}

      {successMessage && (
        <p role="status" aria-live="polite" className="mt-3 rounded-lg bg-[#E7F4ED] px-3 py-2 text-[#1D6339]">
          {successMessage}
        </p>
      )}

      {boundaryEditorOpen && role === "admin" && (
        boundaryGeometry ? (
          <SiteBoundaryEditor
            getMap={getMap}
            geometry={boundaryGeometry}
            saving={isSaving}
            error={boundaryError}
            onSave={saveBoundary}
            onCancel={cancelBoundaryEditor}
            conflictVersion={boundaryConflict?.version ?? null}
            conflictGeometry={boundaryConflict?.geometry ?? null}
            conflictPending={boundaryConflictPending}
            onKeepDraft={keepBoundaryDraft}
            onUseCurrentBoundary={useCurrentBoundary}
            onReloadCurrent={reloadBoundaryConflict}
          />
        ) : (
          <div className="mt-3 space-y-2">
            {boundaryError ? (
              <p role="alert" className="rounded-lg border border-[#E5B8AF] bg-[#FFF8F6] p-2.5 text-[#5E1E11]">
                {boundaryError}
              </p>
            ) : (
              <p role="status" aria-live="polite" className="text-[#436066]">Loading the latest Site boundary…</p>
            )}
            <button
              type="button"
              onClick={cancelBoundaryEditor}
              className="rounded-lg border border-[#CFDDE0] bg-white px-3 py-1.5 text-xs font-medium text-[#0F292E] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0D6E6E]"
            >
              Cancel
            </button>
          </div>
        )
      )}

      {!boundaryEditorOpen && boundaryError && (
        <p role="alert" className="mt-3 rounded-lg border border-[#E5B8AF] bg-[#FFF8F6] p-2.5 text-[#5E1E11]">
          {boundaryError}
        </p>
      )}

      {editorOpen && role === "admin" && (
        <form
          aria-label="Edit Site name"
          onSubmit={saveRename}
          className="mt-3 space-y-3 rounded-lg border border-[#86B9BA] bg-[#F6FBFB] p-3"
        >
          <div>
            <h3 className="font-semibold text-[#0F292E]">Edit Site name</h3>
            {isLoadingEditor ? (
              <p role="status" aria-live="polite" className="mt-1 text-[#436066]">
                Loading the latest Site name…
              </p>
            ) : (
              <>
                <label htmlFor="site-name-editor" className="mt-2 block text-[#436066]">
                  Site name
                </label>
                <input
                  id="site-name-editor"
                  name="name"
                  value={editorName}
                  onChange={(event) => {
                    setEditorName(event.target.value);
                    setEditorError(null);
                  }}
                  disabled={isSaving || isReloadingConflict}
                  aria-invalid={Boolean(editorError && !conflictSite)}
                  aria-describedby={editorError ? "site-name-editor-error" : undefined}
                  className="mt-1 w-full rounded-lg border border-[#A9C1C5] bg-white px-3 py-2 text-sm text-[#0F292E] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0D6E6E] disabled:bg-[#F1F4F4]"
                />
              </>
            )}
          </div>

          {editorError && (
            <div id="site-name-editor-error" role="alert" className="rounded-lg border border-[#E5B8AF] bg-[#FFF8F6] p-2.5 text-[#5E1E11]">
              <p>{editorError}</p>
              {conflictSite && (
                <div className="mt-2 space-y-2">
                  <p>
                    Current Site: <strong>{conflictSite.properties.name}</strong>
                    {" "} (version {conflictSite.properties.version})
                  </p>
                  <button
                    type="button"
                    onClick={useConflictVersion}
                    disabled={isSaving}
                    className="rounded-lg border border-[#8F2F1B]/30 bg-white px-2.5 py-1 text-xs font-semibold text-[#702313] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8F2F1B]"
                  >
                    Use current version
                  </button>
                </div>
              )}
              {editorError.includes("Another admin changed") && (
                <button
                  type="button"
                  onClick={reloadConflictSite}
                  disabled={isReloadingConflict || isSaving}
                  className="mt-2 rounded-lg border border-[#8F2F1B]/30 bg-white px-2.5 py-1 text-xs font-semibold text-[#702313] disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8F2F1B]"
                >
                  {isReloadingConflict ? "Reloading current Site…" : "Reload current Site"}
                </button>
              )}
            </div>
          )}

          {isSaving && (
            <p role="status" aria-live="polite" className="text-[#436066]">
              Saving Site name…
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="submit"
              disabled={isLoadingEditor || isSaving || isReloadingConflict || editorVersion === null}
              className="rounded-lg bg-[#0D6E6E] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0A5858] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0D6E6E]"
            >
              {isSaving ? "Saving…" : "Save name"}
            </button>
            <button
              type="button"
              onClick={cancelEditor}
              disabled={isSaving || isLoadingEditor || isReloadingConflict}
              className="rounded-lg border border-[#CFDDE0] bg-white px-3 py-1.5 text-xs font-medium text-[#0F292E] disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0D6E6E]"
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
