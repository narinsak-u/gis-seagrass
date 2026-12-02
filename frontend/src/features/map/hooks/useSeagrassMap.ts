"use client";

import { useEffect, useRef } from "react";
import * as maplibregl from "maplibre-gl";
import { buildSiteStatusStrokeExpression } from "@/src/features/sites/status";
import { ensureSeagrassMapLayers } from "../map-layers";
import type { ProvinceFeatureCollection } from "@/src/features/provinces/types";
import type {
  BboxBounds,
  SiteFeatureCollection,
} from "@/src/features/sites/types";
import {
  EMPTY_SURVEY_POINT_COLLECTION,
  type SurveyPointFeatureCollection,
} from "@/src/features/surveys/types";
import {
  DEFAULT_MAP_CENTER,
  DEFAULT_MAP_ZOOM,
  EMPTY_FEATURE_COLLECTION,
  EMPTY_PROVINCE_COLLECTION,
  OPENFREEMAP_BRIGHT_STYLE_URL,
  OPENFREEMAP_LIBERTY_STYLE_URL,
  PROVINCE_CASING_LAYER_ID,
  PROVINCE_FILL_LAYER_ID,
  PROVINCE_LINE_LAYER_ID,
  PROVINCE_SOURCE_ID,
  SITE_FILL_LAYER_ID,
  SITE_OUTLINE_LAYER_ID,
  SITE_SOURCE_ID,
  SURVEY_POINT_HALO_LAYER_ID,
  SURVEY_POINT_LAYER_ID,
  SURVEY_POINT_SOURCE_ID,
} from "../map-constants";
import type { SeagrassMapProps } from "../types";


function readMapBounds(map: maplibregl.Map): BboxBounds {
  const bounds = map.getBounds();
  return {
    minLon: bounds.getWest(),
    minLat: bounds.getSouth(),
    maxLon: bounds.getEast(),
    maxLat: bounds.getNorth(),
  };
}

function createSurveyPopupNode(props: Record<string, unknown>, coords: [number, number]): HTMLDivElement {
  const root = document.createElement("div");
  root.style.fontSize = "12px";
  root.style.lineHeight = "1.4";
  root.style.color = "#0F292E";

  const title = document.createElement("div");
  title.style.fontWeight = "600";
  const surveyedOn = typeof props.surveyed_on === "string" ? props.surveyed_on : "Survey";
  const cover =
    typeof props.cover_percent === "number"
      ? `${props.cover_percent}% cover`
      : typeof props.cover_percent === "string"
        ? `${props.cover_percent}% cover`
        : "";
  title.textContent = cover ? `${surveyedOn} · ${cover}` : surveyedOn;
  root.appendChild(title);

  const meta = document.createElement("div");
  meta.style.color = "#436066";
  meta.style.fontSize = "11px";
  meta.textContent = `${coords[0].toFixed(4)}, ${coords[1].toFixed(4)}`;
  root.appendChild(meta);

  if (typeof props.species === "string" && props.species.trim().length > 0) {
    const speciesEl = document.createElement("div");
    speciesEl.style.marginTop = "2px";
    speciesEl.style.fontSize = "11px";
    speciesEl.textContent = `Species: ${props.species}`;
    root.appendChild(speciesEl);
  }

  return root;
}

export function useSeagrassMap({
  sites,
  provinces = null,
  surveyPoints = null,
  selectedSiteCode = null,
  resetViewSignal = 0,
  onInitialBounds,
  onSettledBounds,
  onSelectSite,
  onMapReady,
  onBasemapError,
  basemapStyle = "liberty",
  onBasemapStyleChange,
  siteSelectionEnabled = true,
  surveyPointPlacementEnabled = false,
  onSurveyPointPlace,
  layerVisibility = { sites: true, provinces: true, surveys: true },
}: SeagrassMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const surveyPopupRef = useRef<maplibregl.Popup | null>(null);
  const surveyPlacementMarkerRef = useRef<maplibregl.Marker | null>(null);
  const layersReadyRef = useRef(false);
  const lastWorkingStyleRef = useRef(OPENFREEMAP_LIBERTY_STYLE_URL);
  const requestedStyleRef = useRef(OPENFREEMAP_LIBERTY_STYLE_URL);
  const switchingStyleRef = useRef(false);
  const latestSitesRef = useRef<SiteFeatureCollection>(EMPTY_FEATURE_COLLECTION);
  const latestProvincesRef = useRef<ProvinceFeatureCollection>(EMPTY_PROVINCE_COLLECTION);
  const latestSurveyPointsRef = useRef<SurveyPointFeatureCollection>(EMPTY_SURVEY_POINT_COLLECTION);
  const latestSelectedCodeRef = useRef(selectedSiteCode);
  const siteSelectionEnabledRef = useRef(siteSelectionEnabled);
  const surveyPointPlacementEnabledRef = useRef(surveyPointPlacementEnabled);
  const latestLayerVisibilityRef = useRef(layerVisibility);

  const onInitialBoundsRef = useRef(onInitialBounds);
  const onSettledBoundsRef = useRef(onSettledBounds);
  const onSelectSiteRef = useRef(onSelectSite);
  const onSurveyPointPlaceRef = useRef(onSurveyPointPlace);
  const onMapReadyRef = useRef(onMapReady);
  const onBasemapErrorRef = useRef(onBasemapError);
  const onBasemapStyleChangeRef = useRef(onBasemapStyleChange);

  onInitialBoundsRef.current = onInitialBounds;
  onSettledBoundsRef.current = onSettledBounds;
  onSelectSiteRef.current = onSelectSite;
  onSurveyPointPlaceRef.current = onSurveyPointPlace;
  onMapReadyRef.current = onMapReady;
  onBasemapErrorRef.current = onBasemapError;
  onBasemapStyleChangeRef.current = onBasemapStyleChange;
  latestSitesRef.current = sites ?? EMPTY_FEATURE_COLLECTION;
  latestProvincesRef.current = provinces ?? EMPTY_PROVINCE_COLLECTION;
  latestSurveyPointsRef.current = surveyPoints ?? EMPTY_SURVEY_POINT_COLLECTION;
  siteSelectionEnabledRef.current = siteSelectionEnabled;
  surveyPointPlacementEnabledRef.current = surveyPointPlacementEnabled;
  latestSelectedCodeRef.current = selectedSiteCode;
  latestLayerVisibilityRef.current = layerVisibility;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    maplibregl.setWorkerUrl(
      new URL("maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url).toString(),
    );

    const map = new maplibregl.Map({
      container,
      style: OPENFREEMAP_LIBERTY_STYLE_URL,
      center: DEFAULT_MAP_CENTER,
      zoom: DEFAULT_MAP_ZOOM,
      minZoom: 4,
      maxZoom: 18,
      attributionControl: false,
    });
    mapRef.current = map;

    map.addControl(
      new maplibregl.NavigationControl({ showCompass: true, showZoom: true }),
      "top-right",
    );
    map.addControl(
      new maplibregl.AttributionControl({
        compact: false,
      }),
      "bottom-right",
    );

    const ensureMapLayers = () => {
      ensureSeagrassMapLayers(map, {
        sites: latestSitesRef.current,
        provinces: latestProvincesRef.current,
        surveyPoints: latestSurveyPointsRef.current,
        selectedSiteCode: latestSelectedCodeRef.current,
        visibility: latestLayerVisibilityRef.current,
      });
      layersReadyRef.current = true;
    };

    const handleStyleLoad = () => {
      ensureMapLayers();
      if (switchingStyleRef.current) {
        lastWorkingStyleRef.current = requestedStyleRef.current;
        switchingStyleRef.current = false;
      }
    };

    const handleLoad = () => {
      onMapReadyRef.current?.(map);
      onInitialBoundsRef.current(readMapBounds(map), map.getZoom());
    };

    const handleMoveEnd = () => {
      onSettledBoundsRef.current(readMapBounds(map), map.getZoom());
    };

    const handleSurveyPointClick = (event: maplibregl.MapLayerMouseEvent) => {
      if (surveyPointPlacementEnabledRef.current) return;
      const feature = event.features?.[0];
      if (!feature || feature.geometry.type !== "Point") return;
      const coords = feature.geometry.coordinates as [number, number];
      if (!Array.isArray(coords) || coords.length < 2) return;

      surveyPopupRef.current?.remove();
      const popup = new maplibregl.Popup({
        closeButton: true,
        closeOnClick: true,
        offset: 10,
      })
        .setLngLat([coords[0], coords[1]])
        .setDOMContent(
          createSurveyPopupNode(
            (feature.properties ?? {}) as Record<string, unknown>,
            [coords[0], coords[1]],
          ),
        )
        .addTo(map);
      surveyPopupRef.current = popup;
    };

    const handleSiteClick = (event: maplibregl.MapLayerMouseEvent) => {
      if (map.getLayer(SURVEY_POINT_LAYER_ID)) {
        const pointHits = map.queryRenderedFeatures(event.point, {
          layers: [SURVEY_POINT_LAYER_ID],
        });
        if (pointHits.length > 0) return;
      }
      if (surveyPointPlacementEnabledRef.current || !siteSelectionEnabledRef.current) return;
      const feature = event.features?.[0];
      if (!feature || !onSelectSiteRef.current) return;
      const code = feature.properties?.code;
      if (typeof code !== "string") return;
      const match = latestSitesRef.current.features.find(
        (candidate) => candidate.properties.code === code,
      );
      if (match) {
        onSelectSiteRef.current(match);
      }
    };

    const handleMouseEnter = () => {
      if (surveyPointPlacementEnabledRef.current) return;
      if (onSelectSiteRef.current) {
        map.getCanvas().style.cursor = "pointer";
      }
    };

    const handleSurveyMouseEnter = () => {
      if (surveyPointPlacementEnabledRef.current) return;
      map.getCanvas().style.cursor = "pointer";
    };

    const handleMouseLeave = () => {
      map.getCanvas().style.cursor = surveyPointPlacementEnabledRef.current ? "crosshair" : "";
    };

    const handleMapError = (event: maplibregl.ErrorEvent) => {
      const message = event.error?.message;
      if (switchingStyleRef.current) {
        const workingStyle = lastWorkingStyleRef.current;
        requestedStyleRef.current = workingStyle;
        switchingStyleRef.current = false;
        map.setStyle(workingStyle);
        onBasemapStyleChangeRef.current?.(
          workingStyle === OPENFREEMAP_BRIGHT_STYLE_URL ? "bright" : "liberty",
        );
        onBasemapErrorRef.current?.(
          "That basemap could not load. Returned to the last working style.",
        );
      } else if (message && !layersReadyRef.current) {
        onBasemapErrorRef.current?.(
          "Basemap tiles are temporarily unavailable. Site boundaries can still be loaded.",
        );
      }
    };

    map.on("load", handleLoad);
    map.on("style.load", handleStyleLoad);
    map.on("moveend", handleMoveEnd);
    map.on("click", SURVEY_POINT_LAYER_ID, handleSurveyPointClick);
    map.on("mouseenter", SURVEY_POINT_LAYER_ID, handleSurveyMouseEnter);
    map.on("mouseleave", SURVEY_POINT_LAYER_ID, handleMouseLeave);
    map.on("click", SITE_FILL_LAYER_ID, handleSiteClick);
    map.on("mouseenter", SITE_FILL_LAYER_ID, handleMouseEnter);
    map.on("mouseleave", SITE_FILL_LAYER_ID, handleMouseLeave);
    map.on("error", handleMapError);

    return () => {
      layersReadyRef.current = false;
      surveyPopupRef.current?.remove();
      surveyPopupRef.current = null;
      map.off("load", handleLoad);
      map.off("style.load", handleStyleLoad);
      map.off("moveend", handleMoveEnd);
      map.off("click", SURVEY_POINT_LAYER_ID, handleSurveyPointClick);
      map.off("mouseenter", SURVEY_POINT_LAYER_ID, handleSurveyMouseEnter);
      map.off("mouseleave", SURVEY_POINT_LAYER_ID, handleMouseLeave);
      map.off("click", SITE_FILL_LAYER_ID, handleSiteClick);
      map.off("mouseenter", SITE_FILL_LAYER_ID, handleMouseEnter);
      map.off("mouseleave", SITE_FILL_LAYER_ID, handleMouseLeave);
      map.off("error", handleMapError);
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const styleUrl =
      basemapStyle === "bright"
        ? OPENFREEMAP_BRIGHT_STYLE_URL
        : OPENFREEMAP_LIBERTY_STYLE_URL;
    if (styleUrl === requestedStyleRef.current) return;
    requestedStyleRef.current = styleUrl;
    switchingStyleRef.current = true;
    layersReadyRef.current = false;
    map.setStyle(styleUrl);
  }, [basemapStyle]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !surveyPointPlacementEnabled) return;
    const handlePlacementClick = (event: maplibregl.MapMouseEvent) => {
      const coordinates: [number, number] = [event.lngLat.lng, event.lngLat.lat];
      surveyPlacementMarkerRef.current?.remove();
      surveyPlacementMarkerRef.current = new maplibregl.Marker({ color: "#D97706" })
        .setLngLat(coordinates)
        .addTo(map);
      onSurveyPointPlaceRef.current?.(coordinates);
    };
    map.getCanvas().style.cursor = "crosshair";
    map.on("click", handlePlacementClick);
    return () => {
      map.off("click", handlePlacementClick);
      surveyPlacementMarkerRef.current?.remove();
      surveyPlacementMarkerRef.current = null;
      map.getCanvas().style.cursor = "";
    };
  }, [surveyPointPlacementEnabled]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !layersReadyRef.current) return;
    const source = map.getSource(SITE_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
    if (source) {
      source.setData((sites ?? EMPTY_FEATURE_COLLECTION) as unknown as GeoJSON.FeatureCollection);
    }
  }, [sites]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !layersReadyRef.current) return;
    const source = map.getSource(PROVINCE_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
    if (source) {
      source.setData(
        (provinces ?? EMPTY_PROVINCE_COLLECTION) as unknown as GeoJSON.FeatureCollection,
      );
    }
  }, [provinces]);

  useEffect(() => {
    const nextPoints = surveyPoints ?? EMPTY_SURVEY_POINT_COLLECTION;
    if (nextPoints.features.length === 0) {
      surveyPopupRef.current?.remove();
      surveyPopupRef.current = null;
    }
    const map = mapRef.current;
    if (!map || !layersReadyRef.current) return;
    const source = map.getSource(SURVEY_POINT_SOURCE_ID) as
      | maplibregl.GeoJSONSource
      | undefined;
    if (source) {
      source.setData(nextPoints as unknown as GeoJSON.FeatureCollection);
    }
  }, [surveyPoints]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !layersReadyRef.current) return;
    const selected = selectedSiteCode ?? "";
    if (map.getLayer(SITE_FILL_LAYER_ID)) {
      map.setPaintProperty(SITE_FILL_LAYER_ID, "fill-opacity", [
        "case",
        ["==", ["get", "code"], selected],
        0.82,
        0.62,
      ]);
    }
    if (map.getLayer(SITE_OUTLINE_LAYER_ID)) {
      map.setPaintProperty(SITE_OUTLINE_LAYER_ID, "line-color", [
        "case",
        ["==", ["get", "code"], selected],
        "#0F292E",
        buildSiteStatusStrokeExpression(),
      ]);
      map.setPaintProperty(SITE_OUTLINE_LAYER_ID, "line-width", [
        "case",
        ["==", ["get", "code"], selected],
        3.2,
        1.8,
      ]);
    }
  }, [selectedSiteCode]);

  useEffect(() => {
    if (resetViewSignal === 0) return;
    const map = mapRef.current;
    if (!map) return;
    map.easeTo({
      center: DEFAULT_MAP_CENTER,
      zoom: DEFAULT_MAP_ZOOM,
      duration: 500,
    });
  }, [resetViewSignal]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !layersReadyRef.current) return;
    for (const [enabled, ids] of [
      [layerVisibility.sites, [SITE_FILL_LAYER_ID, SITE_OUTLINE_LAYER_ID]],
      [layerVisibility.provinces, [PROVINCE_FILL_LAYER_ID, PROVINCE_CASING_LAYER_ID, PROVINCE_LINE_LAYER_ID]],
      [layerVisibility.surveys, [SURVEY_POINT_HALO_LAYER_ID, SURVEY_POINT_LAYER_ID]],
    ] as const) {
      for (const id of ids) map.setLayoutProperty(id, "visibility", enabled ? "visible" : "none");
    }
  }, [layerVisibility]);

  return containerRef;
}
