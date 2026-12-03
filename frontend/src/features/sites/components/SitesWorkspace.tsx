"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import type * as maplibregl from "maplibre-gl";
import { ApiClientError } from "@/src/lib/api";
import { useAuthStore } from "@/src/features/auth/auth-store";
import { MapWorkspace } from "@/src/features/map/components/MapWorkspace";
import type { ProvinceFeature } from "@/src/features/provinces/types";
import { SurveyCreateForm } from "@/src/features/surveys/components/SurveyCreateForm";
import { createSiteSurvey, type CreateSiteSurveyInput } from "@/src/features/surveys/api";
import { SurveyHistorySection } from "@/src/features/surveys/components/SurveyHistorySection";
import { useSurveyHistory } from "@/src/features/surveys/hooks/useSurveyHistory";
import { invalidateSurveyHistoryQueries } from "@/src/features/surveys/hooks/survey-history-query";
import { invalidateSiteQueries } from "../hooks/site-detail-query";
import { useSiteDetail } from "../hooks/useSiteDetail";
import {
  computeSiteBounds,
  deriveProvinceOptions,
  EMPTY_SITE_FILTERS,
  filterSiteCollection,
  findPageForSiteCode,
  hasActiveSiteFilters,
  mergeKnownProvinceCodes,
  type ProvinceNameLookup,
  type SiteFilterCriteria,
} from "../filtering";
import { serializeWorkspaceUrl, parseWorkspaceUrl } from "@/src/features/map/url-state";
import { SiteFilters } from "./SiteFilters";
import { SiteTable } from "./SiteTable";
import { SiteDetailPanel } from "./SiteDetailPanel";
import { SitesWorkspacePanel } from "./SitesWorkspacePanel";
import type { BboxBounds, SiteDetailFeature, SiteFeature } from "../types";
import type { ViewportSitesState } from "../viewport";
import { useSitesWorkspaceStore } from "../state/workspace-store";
import { SiteCreateControl } from "./SiteCreateControl";

export interface SitesWorkspaceProps {
  /** Extension slot for Ticket 04 authentication controls. */
  headerActions?: ReactNode;
  /** Optional Province code -> name_th lookup supplied by Ticket 03. */
  provinceNames?: ProvinceNameLookup;
  /** Callback whenever map viewport bounds settle (Ticket 03). */
  onViewportBoundsChange?: (bounds: BboxBounds) => void;
  /** Callback when the MapLibre map instance is ready (Tickets 03, 05). */
  onMapReady?: (map: maplibregl.Map) => void;
  /** Callback when selected Site or its detail changes (Ticket 05). */
  onSelectedSiteChange?: (
    site: SiteDetailFeature | null,
    selectedCode: string | null,
  ) => void;
  /** Extension slot for Ticket 05 protected Survey history inside SiteDetailPanel. */
  renderSurveyHistory?: (site: SiteDetailFeature) => ReactNode;
  /** Number of rows per client-side table page (defaults to 8). */
  pageSize?: number;
}

const DEFAULT_PAGE_SIZE = 8;

const INITIAL_VIEWPORT_STATE: ViewportSitesState = {
  status: "idle",
  data: null,
  error: null,
  bbox: null,
  bboxString: null,
  province: undefined,
};


export function SitesWorkspace({
  headerActions,
  provinceNames,
  onViewportBoundsChange,
  onMapReady,
  onSelectedSiteChange,
  renderSurveyHistory,
  pageSize = DEFAULT_PAGE_SIZE,
}: SitesWorkspaceProps) {
  const token = useAuthStore((state) => state.token);
  const sessionEpoch = useAuthStore((state) => state.sessionEpoch);
  const user = useAuthStore((state) => state.user);
  const setSignInOpen = useAuthStore((state) => state.setSignInOpen);
  const handleUnauthorized = useAuthStore((state) => state.handleUnauthorized);

  const [urlHydrated, setUrlHydrated] = useState(false);
  const [viewportState, setViewportState] = useState<ViewportSitesState>(
    INITIAL_VIEWPORT_STATE,
  );
  const filters = useSitesWorkspaceStore((state) => state.filters);
  const setFilters = useSitesWorkspaceStore((state) => state.setFilters);
  const [knownProvinceCodes, setKnownProvinceCodes] = useState<string[]>([]);
  const [viewportProvinceNames, setViewportProvinceNames] = useState<
    Record<string, string>
  >({});
  const currentPage = useSitesWorkspaceStore((state) => state.currentPage);
  const setCurrentPage = useSitesWorkspaceStore((state) => state.setCurrentPage);
  const selectedSiteCode = useSitesWorkspaceStore((state) => state.selectedSiteCode);
  const selectSite = useSitesWorkspaceStore((state) => state.selectSite);
  const [selectedFeature, setSelectedFeature] = useState<SiteFeature | null>(null);
  const [retrySignal, setRetrySignal] = useState(0);
  const [isCreatingPolygon, setIsCreatingPolygon] = useState(false);
  const [isMobilePanelOpen, setIsMobilePanelOpen] = useState(true);
  const [isEditingBoundary, setIsEditingBoundary] = useState(false);
  const [isBoundarySaving, setIsBoundarySaving] = useState(false);
  const [isCreatingSurvey, setIsCreatingSurvey] = useState(false);
  const [isSurveySaving, setIsSurveySaving] = useState(false);
  const [surveyCreateError, setSurveyCreateError] = useState<string | null>(null);
  const [surveyCreateSuccess, setSurveyCreateSuccess] = useState(false);
  const [surveyPointPlacementActive, setSurveyPointPlacementActive] = useState(false);
  const [surveyMapCoordinates, setSurveyMapCoordinates] = useState<[number, number] | null>(null);
  const surveyRequestId = useRef(0);
  const queryClient = useQueryClient();

  const { state: detailState, retry: retryDetail } = useSiteDetail(selectedSiteCode);
  const {
    state: surveyHistoryState,
    loadMore: loadMoreSurveys,
    retry: retrySurveys,
  } = useSurveyHistory({
    siteCode: selectedSiteCode,
    token,
    sessionEpoch,
    role: user?.role,
    onUnauthorized: (message, requestToken, expectedEpoch) =>
      handleUnauthorized(message, requestToken, expectedEpoch),
  });
  useEffect(() => {
    surveyRequestId.current += 1;
    setIsCreatingSurvey(false);
    setIsSurveySaving(false);
    setSurveyCreateError(null);
    setSurveyCreateSuccess(false);
    setSurveyPointPlacementActive(false);
    setSurveyMapCoordinates(null);
  }, [selectedSiteCode, token, sessionEpoch, user?.role]);

  const mapRef = useRef<maplibregl.Map | null>(null);
  const pendingLinkedFitCode = useRef<string | null>(null);
  const urlWriteMode = useRef<"push" | "replace">("replace");
  useEffect(() => {
    const restore = () => {
      const state = parseWorkspaceUrl(window.location.href);
      setFilters(state.filters);
      selectSite(state.site);
      setSelectedFeature(null);
      pendingLinkedFitCode.current = state.site;
      urlWriteMode.current = "replace";
      setUrlHydrated(true);
    };
    restore();
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, [selectSite, setFilters]);
  useEffect(() => {
    if (!urlHydrated) return;
    const nextUrl = serializeWorkspaceUrl(window.location.href, {
      site: selectedSiteCode,
      filters,
    });
    const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (nextUrl !== currentUrl) {
      window.history[urlWriteMode.current === "push" ? "pushState" : "replaceState"](
        null,
        "",
        nextUrl,
      );
    }
    urlWriteMode.current = "replace";
  }, [urlHydrated, selectedSiteCode, filters]);
  const fitPendingLinkedSite = useCallback(() => {
    const site = detailState.data;
    const code = pendingLinkedFitCode.current;
    const map = mapRef.current;
    if (!code || site?.properties.code !== code || !map) return;
    const bounds = computeSiteBounds(site.geometry);
    if (bounds) {
      map.fitBounds(
        [[bounds.minLon, bounds.minLat], [bounds.maxLon, bounds.maxLat]],
        { padding: { top: 64, bottom: 72, left: 48, right: 48 }, maxZoom: 14, duration: 550 },
      );
    }
    pendingLinkedFitCode.current = null;
  }, [detailState.data]);
  useEffect(fitPendingLinkedSite, [fitPendingLinkedSite]);
  const onSelectedSiteChangeRef = useRef(onSelectedSiteChange);
  const onMapReadyRef = useRef(onMapReady);

  onSelectedSiteChangeRef.current = onSelectedSiteChange;
  onMapReadyRef.current = onMapReady;

  useEffect(() => {
    onSelectedSiteChangeRef.current?.(detailState.data, detailState.selectedCode);
  }, [detailState.data, detailState.selectedCode]);

  const handleViewportStateChange = useCallback((next: ViewportSitesState) => {
    setViewportState(next);
    if (next.status === "ready" || next.status === "empty") {
      const features = next.data?.features ?? [];
      const isProvinceFiltered = Boolean(next.province && next.province.trim().length > 0);
      setKnownProvinceCodes((prev) =>
        mergeKnownProvinceCodes(prev, features, isProvinceFiltered),
      );
    }
  }, []);

  const filteredCollection = useMemo(
    () => filterSiteCollection(viewportState.data, filters),
    [viewportState.data, filters],
  );

  const filteredFeatures = useMemo(
    () => filteredCollection?.features ?? [],
    [filteredCollection],
  );

  const filteredFeaturesRef = useRef<readonly SiteFeature[]>(filteredFeatures);
  filteredFeaturesRef.current = filteredFeatures;

  const handleProvincesChange = useCallback((provinces: ProvinceFeature[]) => {
    if (provinces.length === 0) return;
    setViewportProvinceNames((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const province of provinces) {
        const code = province.properties.code?.trim();
        const nameTh = province.properties.name_th?.trim();
        if (code && nameTh && next[code] !== nameTh) {
          next[code] = nameTh;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, []);

  const mergedProvinceNames = useMemo(() => {
    const merged = new Map<string, string>(Object.entries(viewportProvinceNames));
    if (provinceNames) {
      if (provinceNames instanceof Map) {
        for (const [code, name] of provinceNames.entries()) {
          merged.set(code, name);
        }
      } else {
        for (const [code, name] of Object.entries(provinceNames)) {
          merged.set(code, name);
        }
      }
    }
    return merged;
  }, [viewportProvinceNames, provinceNames]);

  const provinceOptions = useMemo(
    () =>
      deriveProvinceOptions({
        knownCodes: knownProvinceCodes,
        viewportFeatures: viewportState.data?.features ?? [],
        activeProvince: filters.province,
        provinceNames: mergedProvinceNames,
      }),
    [knownProvinceCodes, viewportState.data, filters.province, mergedProvinceNames],
  );

  const handleMapReady = useCallback((map: maplibregl.Map) => {
    mapRef.current = map;
    fitPendingLinkedSite();
    onMapReadyRef.current?.(map);
  }, [fitPendingLinkedSite]);
  const handleBoundaryEditModeChange = useCallback((active: boolean) => {
    setIsEditingBoundary(active);
  }, []);
  const handleBoundarySaveStateChange = useCallback((saving: boolean) => {
    setIsBoundarySaving(saving);
  }, []);
  const getMap = useCallback(() => mapRef.current, []);
  const handleCreateModeChange = useCallback((active: boolean) => {
    setIsCreatingPolygon(active);
  }, []);

  const handleFiltersChange = useCallback((next: SiteFilterCriteria) => {
    setFilters(next);
  }, [setFilters]);

  const handleClearFilters = useCallback(() => {
    setFilters(EMPTY_SITE_FILTERS);
  }, [setFilters]);

  const handleSelectRow = useCallback((feature: SiteFeature) => {
    if (isBoundarySaving) return;
    if (
      isEditingBoundary &&
      feature.properties.code !== selectedSiteCode &&
      !window.confirm("Discard boundary editing and switch Sites?")
    ) return;
    urlWriteMode.current = selectedSiteCode === feature.properties.code ? "replace" : "push";
    pendingLinkedFitCode.current = null;
    setSelectedFeature(feature);
    selectSite(feature.properties.code);
    setIsMobilePanelOpen(true);

    const map = mapRef.current;
    const bounds = computeSiteBounds(feature.geometry);
    if (map && bounds) {
      map.fitBounds(
        [
          [bounds.minLon, bounds.minLat],
          [bounds.maxLon, bounds.maxLat],
        ],
        {
          padding: { top: 64, bottom: 72, left: 48, right: 48 },
          maxZoom: 14,
          duration: 550,
        },
      );
    }
  }, [isBoundarySaving, isEditingBoundary, selectedSiteCode, selectSite]);

  const handleSelectPolygon = useCallback(
    (feature: SiteFeature) => {
      if (isBoundarySaving) return;
      if (
        isEditingBoundary &&
        feature.properties.code !== selectedSiteCode &&
        !window.confirm("Discard boundary editing and switch Sites?")
      ) return;
      urlWriteMode.current = selectedSiteCode === feature.properties.code ? "replace" : "push";
      pendingLinkedFitCode.current = null;
      setSelectedFeature(feature);
      selectSite(feature.properties.code);
      setIsMobilePanelOpen(true);

      const targetPage = findPageForSiteCode(
        filteredFeaturesRef.current,
        feature.properties.code,
        pageSize,
      );
      if (targetPage !== null) {
        setCurrentPage(targetPage);
      }
    },
    [isBoundarySaving, isEditingBoundary, selectedSiteCode, pageSize, selectSite, setCurrentPage],
  );

  const handleCloseDetail = useCallback(() => {
    setSelectedFeature(null);
    urlWriteMode.current = selectedSiteCode === null ? "replace" : "push";
    pendingLinkedFitCode.current = null;
    selectSite(null);
  }, [selectedSiteCode, selectSite]);

  const handleRetryDetail = useCallback(() => {
    void retryDetail();
  }, [retryDetail]);

  const handleRetryViewport = useCallback(() => {
    setRetrySignal((count) => count + 1);
  }, []);

  const handleLoadMoreSurveys = useCallback(() => {
    void loadMoreSurveys();
  }, [loadMoreSurveys]);

  const handleRetrySurveys = useCallback(() => {
    void retrySurveys();
  }, [retrySurveys]);

  const handleRequestSignIn = useCallback(() => {
    setSignInOpen(true);
  }, [setSignInOpen]);
  const handleStartMapPlacement = useCallback(() => {
    setSurveyMapCoordinates(null);
    setSurveyPointPlacementActive(true);
  }, []);
  const handleCancelMapPlacement = useCallback(() => {
    setSurveyPointPlacementActive(false);
    setSurveyMapCoordinates(null);
  }, []);
  const handleSurveyPointPlace = useCallback((coordinates: [number, number]) => {
    setSurveyMapCoordinates(coordinates);
    setSurveyPointPlacementActive(false);
  }, []);
  const handleCancelSurveyCreate = useCallback(() => {
    surveyRequestId.current += 1;
    setIsCreatingSurvey(false);
    setIsSurveySaving(false);
    setSurveyCreateError(null);
    setSurveyPointPlacementActive(false);
    setSurveyMapCoordinates(null);
  }, []);
  const handleCreateSurvey = useCallback(async (survey: CreateSiteSurveyInput) => {
    const code = selectedSiteCode;
    const requestToken = token;
    const expectedEpoch = sessionEpoch;
    if (!code || !requestToken || user?.role !== "admin") return;

    const requestId = ++surveyRequestId.current;
    const isCurrentSession = () => {
      const session = useAuthStore.getState();
      return session.token === requestToken &&
        session.sessionEpoch === expectedEpoch &&
        session.user?.role === "admin";
    };
    const isCurrentRequest = () =>
      requestId === surveyRequestId.current &&
      isCurrentSession() &&
      useSitesWorkspaceStore.getState().selectedSiteCode === code;
    setIsSurveySaving(true);
    setSurveyCreateError(null);
    try {
      await createSiteSurvey({ code, token: requestToken, survey });
      if (!isCurrentSession()) return;
      await Promise.all([
        invalidateSiteQueries(queryClient, code),
        invalidateSurveyHistoryQueries(queryClient, expectedEpoch, code),
      ]);
      if (!isCurrentRequest()) return;
      setSurveyCreateSuccess(true);
      setIsCreatingSurvey(false);
      setSurveyPointPlacementActive(false);
      setSurveyMapCoordinates(null);
    } catch (error) {
      if (!isCurrentSession()) return;
      if (error instanceof ApiClientError && error.status === 401) {
        handleUnauthorized(error.message, requestToken, expectedEpoch);
      }
      if (!isCurrentRequest()) return;
      setSurveyCreateError(error instanceof Error ? error.message : "Unable to save Survey");
    } finally {
      if (isCurrentRequest()) setIsSurveySaving(false);
    }
  }, [selectedSiteCode, token, sessionEpoch, user?.role, queryClient, handleUnauthorized]);

  const defaultRenderSurveyHistory = useCallback(
    (site: SiteDetailFeature) => (
      <div className="space-y-3">
        {renderSurveyHistory ? renderSurveyHistory(site) : (
          <SurveyHistorySection
            site={site}
            historyState={surveyHistoryState}
            onRequestSignIn={handleRequestSignIn}
            onLoadMore={handleLoadMoreSurveys}
            onRetry={handleRetrySurveys}
          />
        )}
        {surveyCreateSuccess && <p role="status" className="text-xs font-medium text-[#0B6E4F]">Survey saved successfully.</p>}
        {user?.role === "admin" && token && !isCreatingPolygon && !isEditingBoundary && (
          <>
            {!isCreatingSurvey && (
              <button
                type="button"
                onClick={() => {
                  setSurveyCreateError(null);
                  setSurveyCreateSuccess(false);
                  setIsCreatingSurvey(true);
                }}
                className="w-full rounded-lg bg-[#0D6E6E] px-3 py-2 text-xs font-semibold text-white hover:bg-[#095252] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0D6E6E]"
              >
                Record Survey
              </button>
            )}
            {isCreatingSurvey && (
              <SurveyCreateForm
                mapPlacementActive={surveyPointPlacementActive}
                mapCoordinates={surveyMapCoordinates}
                isSaving={isSurveySaving}
                error={surveyCreateError}
                onStartMapPlacement={handleStartMapPlacement}
                onCancelMapPlacement={handleCancelMapPlacement}
                onSubmit={handleCreateSurvey}
                onCancel={handleCancelSurveyCreate}
              />
            )}
          </>
        )}
      </div>
    ),
    [
      renderSurveyHistory,
      surveyHistoryState,
      handleRequestSignIn,
      handleLoadMoreSurveys,
      handleRetrySurveys,
      surveyCreateSuccess,
      user?.role,
      token,
      isCreatingPolygon,
      isEditingBoundary,
      isCreatingSurvey,
      surveyPointPlacementActive,
      surveyMapCoordinates,
      isSurveySaving,
      surveyCreateError,
      handleStartMapPlacement,
      handleCancelMapPlacement,
      handleCreateSurvey,
      handleCancelSurveyCreate,
    ],
  );

  const totalInView = viewportState.data?.features.length ?? 0;
  const matchedCount = filteredFeatures.length;
  const filtersActive = hasActiveSiteFilters(filters);

  const sidePanel = (onResetView: () => void) => (
    <SitesWorkspacePanel
      isMobilePanelOpen={isMobilePanelOpen}
      hasSelectedSite={Boolean(selectedSiteCode)}
      matchedCount={matchedCount}
      onToggleMobilePanel={() => setIsMobilePanelOpen((open) => !open)}
    >
      <SiteFilters
        filters={filters}
        provinceOptions={provinceOptions}
        matchedCount={matchedCount}
        totalInView={totalInView}
        isLoading={viewportState.status === "loading"}
        onChange={handleFiltersChange}
        onClear={handleClearFilters}
      />

      <SiteTable
        features={filteredFeatures}
        page={currentPage}
        pageSize={pageSize}
        selectedSiteCode={selectedSiteCode}
        viewportStatus={viewportState.status}
        viewportError={viewportState.error}
        hasActiveFilters={filtersActive}
        provinceNames={mergedProvinceNames}
        onSelectRow={handleSelectRow}
        onPageChange={setCurrentPage}
        onClearFilters={handleClearFilters}
        onRetry={handleRetryViewport}
        onResetView={onResetView}
      />

      <SiteDetailPanel
        selectedFeature={selectedFeature}
        detailState={detailState}
        provinceNames={mergedProvinceNames}
        getMap={getMap}
        onBoundaryEditModeChange={handleBoundaryEditModeChange}
        onBoundarySaveStateChange={handleBoundarySaveStateChange}
        boundaryEditingDisabled={isCreatingPolygon || isCreatingSurvey}
        onClose={handleCloseDetail}
        onRetry={handleRetryDetail}
        renderSurveyHistory={defaultRenderSurveyHistory}
      />
    </SitesWorkspacePanel>
  );

  return (
    <MapWorkspace
      headerActions={headerActions}
      siteCreationAction={user?.role === "admin" && token && !isCreatingSurvey && !isEditingBoundary && !surveyPointPlacementActive ? (
        <SiteCreateControl getMap={getMap} onModeChange={handleCreateModeChange} />
      ) : null}
      sidePanel={sidePanel}
      provinceFilter={filters.province || undefined}
      visibleSitesOverride={filteredCollection}
      selectedSiteCode={selectedSiteCode}
      surveyPoints={surveyHistoryState.points}
      surveyToken={token}
      surveyRole={user?.role}
      surveySessionEpoch={sessionEpoch}
      onSurveyUnauthorized={handleUnauthorized}
      surveyPointPlacementEnabled={surveyPointPlacementActive}
      onSurveyPointPlace={handleSurveyPointPlace}
      onSelectSite={handleSelectPolygon}
      onMapReady={handleMapReady}
      onViewportStateChange={handleViewportStateChange}
      onViewportBoundsChange={onViewportBoundsChange}
      onProvincesChange={handleProvincesChange}
      retrySignal={retrySignal}
      siteSelectionEnabled={!isCreatingPolygon && !isEditingBoundary && !surveyPointPlacementActive}
    />
  );
}
