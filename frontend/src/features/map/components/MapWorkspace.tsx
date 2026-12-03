"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type * as maplibregl from "maplibre-gl";
import { ApiClientError } from "@/src/lib/api";
import {
  provinceViewportQueryOptions,
  type ViewportProvincesState,
} from "@/src/features/provinces/provinces-viewport";
import type { ProvinceFeature } from "@/src/features/provinces/types";
import type {
  BboxBounds,
  SiteFeature,
  SiteFeatureCollection,
} from "@/src/features/sites/types";
import {
  createViewportDebouncer,
  formatBbox,
  isValidBboxBounds,
  normalizeBboxBounds,
  siteViewportQueryOptions,
  type ViewportSitesState,
} from "@/src/features/sites/viewport";
import type { SurveyPointFeatureCollection } from "@/src/features/surveys/types";
import {
  fetchSurveyViewport,
  resolveVisibleSurveyPoints,
  shouldFetchSurveyViewport,
} from "@/src/features/surveys/viewport-api";
import { isAuthorizedSurveyRole } from "@/src/features/surveys/types";

import { AppHeader } from "@/src/features/shared/components/AppHeader";
import { SeagrassMap } from "./SeagrassMap";
import { MapWorkspaceStatus } from "./MapWorkspaceStatus";

export interface MapWorkspaceProps {
  /** Extension slot for Ticket 04 authentication bar / identity display. */
  headerActions?: ReactNode;
  /** Admin Site creation control. */
  siteCreationAction?: ReactNode;
  /** Extension slot for Ticket 02 synchronized viewport table, filters, and Site detail panel. */
  sidePanel?: ReactNode | ((onResetView: () => void) => ReactNode);
  /** Optional province filter forwarded to /api/sites.geojson?province=... (Ticket 02). */
  provinceFilter?: string;
  /** Optional client-side filtered GeoJSON override for map rendering (Ticket 02). */
  visibleSitesOverride?: SiteFeatureCollection | null;
  /** Optional selected Site code for polygon highlighting (Ticket 02). */
  selectedSiteCode?: string | null;
  /** Optional selected-Site Survey points plotted above Site polygons (Ticket 05). */
  surveyPoints?: SurveyPointFeatureCollection | null;
  surveyToken?: string | null;
  surveyRole?: string | null;
  surveySessionEpoch?: number;
  onSurveyUnauthorized?: (message: string, token: string, expectedEpoch: number) => void;
  /** Whether a map click should place a Survey point draft. */
  surveyPointPlacementEnabled?: boolean;
  /** Receives coordinates selected while placing a Survey point. */
  onSurveyPointPlace?: (coordinates: [number, number]) => void;
  /** Callback when a Site polygon is clicked on the map (Ticket 02). */
  onSelectSite?: (feature: SiteFeature) => void;
  /** Callback when the MapLibre instance finishes initial load (Tickets 02, 03, 05). */
  onMapReady?: (map: maplibregl.Map) => void;
  /** Callback whenever viewport sites state updates (Ticket 02). */
  onViewportStateChange?: (state: ViewportSitesState) => void;
  /** Callback whenever map viewport bounds settle (Ticket 03 Province boundaries). */
  onViewportBoundsChange?: (bounds: BboxBounds) => void;
  /** Incrementing signal from sidePanel to retry the active viewport request. */
  retrySignal?: number;
  /** Callback whenever viewport Province features load so filters can enrich labels (Ticket 02). */
  onProvincesChange?: (provinces: ProvinceFeature[]) => void;
  /** Whether persisted Site polygons can be selected. */
  siteSelectionEnabled?: boolean;
}



export function MapWorkspace({
  headerActions,
  siteCreationAction,
  sidePanel,
  provinceFilter,
  visibleSitesOverride,
  selectedSiteCode = null,
  surveyToken = null,
  surveyRole = null,
  surveySessionEpoch = 0,
  onSurveyUnauthorized,
  surveyPoints = null,
  surveyPointPlacementEnabled = false,
  onSurveyPointPlace,
  onSelectSite,
  onMapReady,
  onViewportStateChange,
  onViewportBoundsChange,
  retrySignal = 0,
  onProvincesChange,
  siteSelectionEnabled = true,
}: MapWorkspaceProps) {
  const [zoom, setZoom] = useState(0);
  const [layerVisibility, setLayerVisibility] = useState({ sites: true, provinces: true, surveys: true });
  const [basemapStyle, setBasemapStyle] = useState<"liberty" | "bright">("liberty");
  const [resetViewSignal, setResetViewSignal] = useState(0);
  const [settledBounds, setSettledBounds] = useState<BboxBounds | null>(null);
  const [basemapNotice, setBasemapNotice] = useState<string | null>(null);
  const [viewportPending, setViewportPending] = useState(false);
  const queryClient = useQueryClient();

  const onViewportStateChangeRef = useRef(onViewportStateChange);
  const onViewportBoundsChangeRef = useRef(onViewportBoundsChange);
  const onProvincesChangeRef = useRef(onProvincesChange);
  const onSurveyUnauthorizedRef = useRef(onSurveyUnauthorized);
  onSurveyUnauthorizedRef.current = onSurveyUnauthorized;
  const handledRetrySignalRef = useRef(retrySignal);
  const viewportDebouncerRef = useRef<ReturnType<typeof createViewportDebouncer> | null>(null);
  if (!viewportDebouncerRef.current) {
    viewportDebouncerRef.current = createViewportDebouncer((bounds) => {
      setSettledBounds(bounds);
      setViewportPending(false);
    });
  }
  const normalizedBounds = settledBounds ? normalizeBboxBounds(settledBounds) : null;
  const bboxString =
    settledBounds &&
    isValidBboxBounds(settledBounds) &&
    normalizedBounds &&
    isValidBboxBounds(normalizedBounds)
      ? formatBbox(normalizedBounds)
      : null;
  const surveyEligible = shouldFetchSurveyViewport({
    enabled: Boolean(surveyToken && layerVisibility.surveys && bboxString && !viewportPending),
    role: surveyRole,
    selectedSiteCode,
    zoom,
  });
  const surveyViewportQuery = useQuery({
    queryKey: ["surveys", "viewport", surveySessionEpoch, bboxString],
    queryFn: async ({ signal }) => {
      const requestToken = surveyToken!;
      const expectedEpoch = surveySessionEpoch;
      try {
        return await fetchSurveyViewport({ bbox: bboxString!, token: requestToken, signal });
      } catch (error) {
        if (error instanceof ApiClientError && error.status === 401) {
          onSurveyUnauthorizedRef.current?.(error.message, requestToken, expectedEpoch);
        }
        throw error;
      }
    },
    enabled: surveyEligible,
    retry: (failureCount, error) => {
      if (error instanceof ApiClientError && (error.status === 401 || error.status === 403)) {
        return false;
      }
      return failureCount < 1;
    },
  });
  useEffect(() => {
    if (!surveyToken || !isAuthorizedSurveyRole(surveyRole)) {
      void queryClient.cancelQueries({ queryKey: ["surveys", "viewport"] });
      queryClient.removeQueries({ queryKey: ["surveys", "viewport"] });
    }
  }, [surveyToken, surveyRole, queryClient]);
  useEffect(() => {
    if (!surveyEligible) void queryClient.cancelQueries({ queryKey: ["surveys", "viewport"] });
  }, [surveyEligible, queryClient]);
  const authorized = Boolean(surveyToken && isAuthorizedSurveyRole(surveyRole));
  const visibleSurveyPoints = resolveVisibleSurveyPoints({
    authorized,
    selectedSiteCode,
    selectedSitePoints: surveyPoints,
    viewportEligible: surveyEligible,
    viewportPoints: surveyViewportQuery.data,
    viewportIsError: surveyViewportQuery.isError,
  });
  const provincesQuery = useQuery({
    ...provinceViewportQueryOptions(bboxString ?? ""),
    enabled: bboxString !== null && !viewportPending,
  });
  const provincesState: ViewportProvincesState = {
    status: getViewportStatus(settledBounds, bboxString, viewportPending, provincesQuery, provincesQuery.data),
    data: bboxString && !viewportPending ? provincesQuery.data ?? null : null,
    error: getViewportError(provincesQuery.error),
    bbox: normalizedBounds,
    bboxString,
  };
  const sitesQuery = useQuery({
    ...siteViewportQueryOptions(bboxString ?? "", provinceFilter),
    enabled: bboxString !== null && !viewportPending,
  });
  const viewportState: ViewportSitesState = {
    status: getViewportStatus(settledBounds, bboxString, viewportPending, sitesQuery, sitesQuery.data),
    data: bboxString && !viewportPending ? sitesQuery.data ?? null : null,
    error: getViewportError(sitesQuery.error),
    bbox: normalizedBounds,
    bboxString,
    province: provinceFilter,
  };

  onViewportStateChangeRef.current = onViewportStateChange;
  onViewportBoundsChangeRef.current = onViewportBoundsChange;
  onProvincesChangeRef.current = onProvincesChange;

  useEffect(() => {
    onViewportStateChangeRef.current?.(viewportState);
  }, [viewportState.status, viewportState.data, sitesQuery.error, viewportState.bboxString, provinceFilter]);

  useEffect(() => {
    if (!viewportPending && bboxString && provincesQuery.data) {
      onProvincesChangeRef.current?.(provincesQuery.data.features);
    }
  }, [provincesQuery.data, bboxString, viewportPending]);

  useEffect(() => {
    if (retrySignal <= handledRetrySignalRef.current) return;
    handledRetrySignalRef.current = retrySignal;
    if (bboxString && !viewportPending) void sitesQuery.refetch();
  }, [retrySignal, sitesQuery.refetch, bboxString, viewportPending]);

  const handleInitialBounds = useCallback((bounds: BboxBounds, initialZoom: number) => {
    setZoom(initialZoom);
    onViewportBoundsChangeRef.current?.(bounds);
    viewportDebouncerRef.current?.cancel();
    setViewportPending(false);
    setSettledBounds(bounds);
  }, []);

  const handleSettledBounds = useCallback((bounds: BboxBounds, nextZoom: number) => {
    setZoom(nextZoom);
    onViewportBoundsChangeRef.current?.(bounds);
    const nextBounds = isValidBboxBounds(bounds) ? normalizeBboxBounds(bounds) : null;
    if (bboxString && nextBounds && isValidBboxBounds(nextBounds) && formatBbox(nextBounds) === bboxString) {
      return;
    }
    void queryClient.cancelQueries({ queryKey: ["sites", "viewport"] });
    void queryClient.cancelQueries({ queryKey: ["provinces", "viewport"] });
    void queryClient.cancelQueries({ queryKey: ["surveys", "viewport"] });
    setViewportPending(true);
    onViewportStateChangeRef.current?.({
      status: "loading",
      data: null,
      error: null,
      bbox: null,
      bboxString: null,
      province: provinceFilter,
    });
    setSettledBounds(null);
    viewportDebouncerRef.current?.schedule(bounds);
  }, [bboxString, queryClient, provinceFilter]);

  const handleRetry = useCallback(() => {
    if (bboxString) void sitesQuery.refetch();
  }, [bboxString, sitesQuery.refetch]);

  const handleRetryProvinces = useCallback(() => {
    if (bboxString) void provincesQuery.refetch();
  }, [bboxString, provincesQuery.refetch]);

  const handleResetView = useCallback(() => {
    setResetViewSignal((count) => count + 1);
  }, []);

  const displayedSites =
    viewportPending || !bboxString
      ? null
      : visibleSitesOverride !== undefined ? visibleSitesOverride : viewportState.data;
  const siteCount = displayedSites?.features.length ?? 0;
  const provinceCount = provincesState.data?.features.length ?? 0;

  return (
    <div className="flex h-dvh w-full flex-col overflow-hidden bg-[#EEF4F5] text-[#0F292E]">
      <AppHeader
        activeRoute="map"
        actions={
          <button
            type="button"
            onClick={handleResetView}
            className="rounded-lg border border-[#CFDDE0] bg-white px-2.5 py-1.5 text-xs font-medium text-[#0F292E] transition-colors hover:bg-[#EDF4F5] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0D6E6E]"
          >
            Reset view
          </button>
        }
        headerActions={headerActions}
      />

      <main className="relative flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
        <section
          aria-label="Map workspace"
          className="relative min-h-0 min-w-0 flex-1 overflow-hidden"
        >
          {siteCreationAction && (
            <div className="absolute left-3 top-3 z-20">
              {siteCreationAction}
            </div>
          )}
          <div className="absolute right-3 top-28 z-20 flex max-w-[calc(100%-1.5rem)] flex-col gap-2">
            <fieldset className="rounded-lg border border-[#CFDDE0] bg-white/95 p-2 text-xs shadow">
              <legend className="sr-only">Basemap</legend>
              <label className="flex min-h-8 items-center gap-2 px-1 font-medium">
                Style
                <select
                  aria-label="Basemap"
                  value={basemapStyle}
                  onChange={(event) => {
                    setBasemapNotice(null);
                    setBasemapStyle(event.currentTarget.value as "liberty" | "bright");
                  }}
                  className="min-h-8 min-w-0 rounded border border-[#CFDDE0] bg-white px-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0D6E6E]"
                >
                  <option value="liberty">OpenFreeMap Liberty</option>
                  <option value="bright">OpenFreeMap Bright</option>
                </select>
              </label>
              <p className="max-w-64 px-1 pt-1 text-[10px] leading-4 text-[#52666B]">
                <a href="https://openfreemap.org/" target="_blank" rel="noreferrer" className="underline">OpenFreeMap</a>
                {" · "}
                <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" className="underline">© OpenStreetMap contributors (ODbL)</a>
                {" · "}
                <a href="https://openmaptiles.org/" target="_blank" rel="noreferrer" className="underline">© OpenMapTiles (CC BY 4.0)</a>
              </p>
            </fieldset>
            <fieldset className="rounded-lg border border-[#CFDDE0] bg-white/95 p-2 text-xs shadow">
              <legend className="sr-only">Map layers</legend>
              {(["sites", "provinces", "surveys"] as const).map((layer) => (
                <label key={layer} className="flex min-h-8 items-center gap-2 px-1">
                  <input
                    type="checkbox"
                    checked={layerVisibility[layer]}
                    onChange={(event) => {
                      const checked = event.currentTarget.checked;
                      setLayerVisibility((current) => ({ ...current, [layer]: checked }));
                    }}
                  />
                  {layer === "surveys" ? "Surveys" : layer[0].toUpperCase() + layer.slice(1)}
                </label>
              ))}
              <p className="max-w-48 px-1 pt-1 text-[10px] text-[#52666B]">
                {isAuthorizedSurveyRole(surveyRole) && surveyToken
                  ? "Surveys shown at zoom 12+ or for the selected Site."
                  : "Sign in with an authorized role to view protected Survey points."}
              </p>
            </fieldset>
          </div>
          <SeagrassMap
            sites={displayedSites}
            provinces={provincesState.data}
            surveyPoints={visibleSurveyPoints}
            selectedSiteCode={selectedSiteCode}
            layerVisibility={layerVisibility}
            basemapStyle={basemapStyle}
            onBasemapStyleChange={setBasemapStyle}
            siteSelectionEnabled={siteSelectionEnabled}
            surveyPointPlacementEnabled={surveyPointPlacementEnabled}
            onSurveyPointPlace={onSurveyPointPlace}
            resetViewSignal={resetViewSignal}
            onInitialBounds={handleInitialBounds}
            onSettledBounds={handleSettledBounds}
            onSelectSite={onSelectSite}
            onMapReady={onMapReady}
            onBasemapError={setBasemapNotice}
          />

          <MapWorkspaceStatus
            siteState={viewportState}
            provinceState={provincesState}
            siteCount={siteCount}
            provinceCount={provinceCount}
            surveyPointCount={
              layerVisibility.surveys ? (visibleSurveyPoints?.features.length ?? 0) : 0
            }
            basemapNotice={basemapNotice}
            onRetrySites={handleRetry}
            onResetView={handleResetView}
            onRetryProvinces={handleRetryProvinces}
          />
        </section>

        {typeof sidePanel === "function" ? sidePanel(handleResetView) : sidePanel}
      </main>
    </div>
  );
}

function getViewportStatus(
  bounds: BboxBounds | null,
  bboxString: string | null,
  pending: boolean,
  query: { isPending: boolean; isFetching: boolean; isError: boolean },
  data: { features: readonly unknown[] } | undefined,
): ViewportSitesState["status"] {
  if (pending) return "loading";
  if (!bounds) return "idle";
  if (!bboxString) return "invalid";
  if (query.isPending || query.isFetching) return "loading";
  if (query.isError) return "error";
  if (data) return data.features.length ? "ready" : "empty";
  return "idle";
}

function getViewportError(error: unknown): ViewportSitesState["error"] {
  if (!error) return null;
  return {
    code: error instanceof ApiClientError ? error.code : "NETWORK_ERROR",
    message: error instanceof Error ? error.message : "Request failed",
    status: error instanceof ApiClientError ? error.status : undefined,
  };
}
