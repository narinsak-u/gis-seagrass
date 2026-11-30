"use client";

import { useEffect, useRef, useState } from "react";
import type * as maplibregl from "maplibre-gl";
import { TerraDraw, TerraDrawPolygonMode } from "terra-draw";
import { TerraDrawMapLibreGLAdapter } from "terra-draw-maplibre-gl-adapter";
import { ApiClientError } from "@/src/lib/api";
import { useAuthStore } from "@/src/features/auth/auth-store";
import { createSite } from "../api";
import { parseSiteGeometryCoordinates } from "../site-creation";
import type { SiteGeometry } from "../types";
import { useQueryClient } from "@tanstack/react-query";
import { dashboardQueryKeys } from "@/src/features/dashboard/hooks/dashboard-query";
import { siteQueryKeys } from "../hooks/site-detail-query";

interface SiteCreateControlProps {
  getMap: () => maplibregl.Map | null;
  onModeChange: (active: boolean) => void;
}

const DRAFT_SOURCE_ID = "seagrass-site-create-draft";
const DRAFT_FILL_LAYER_ID = "seagrass-site-create-draft-fill";
const DRAFT_OUTLINE_LAYER_ID = "seagrass-site-create-draft-outline";

function previewDraft(map: maplibregl.Map | null, geometry: SiteGeometry | null) {
  if (!map) return () => {};
  const source = map.getSource(DRAFT_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
  if (geometry) {
    const feature = { type: "Feature" as const, properties: {}, geometry };
    if (source) {
      source.setData(feature);
    } else {
      map.addSource(DRAFT_SOURCE_ID, { type: "geojson", data: feature });
      map.addLayer({
        id: DRAFT_FILL_LAYER_ID,
        type: "fill",
        source: DRAFT_SOURCE_ID,
        paint: { "fill-color": "#F59E0B", "fill-opacity": 0.28 },
      });
      map.addLayer({
        id: DRAFT_OUTLINE_LAYER_ID,
        type: "line",
        source: DRAFT_SOURCE_ID,
        paint: { "line-color": "#B45309", "line-width": 3, "line-dasharray": [2, 1] },
      });
    }
  }
  return () => {
    if (map.getLayer(DRAFT_OUTLINE_LAYER_ID)) map.removeLayer(DRAFT_OUTLINE_LAYER_ID);
    if (map.getLayer(DRAFT_FILL_LAYER_ID)) map.removeLayer(DRAFT_FILL_LAYER_ID);
    if (map.getSource(DRAFT_SOURCE_ID)) map.removeSource(DRAFT_SOURCE_ID);
  };
}

export function SiteCreateControl({ getMap, onModeChange }: SiteCreateControlProps) {
  const token = useAuthStore((state) => state.token);
  const user = useAuthStore((state) => state.user);
  const sessionEpoch = useAuthStore((state) => state.sessionEpoch);
  const handleUnauthorized = useAuthStore((state) => state.handleUnauthorized);
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [drawing, setDrawing] = useState(false);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [coordinates, setCoordinates] = useState("");
  const [geometry, setGeometry] = useState<SiteGeometry | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const drawRef = useRef<TerraDraw | null>(null);
  const requestId = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const savingRef = useRef(false);

  useEffect(() => {
    if (!geometry) return;
    const map = getMap();
    if (!map) return;
    return previewDraft(map, geometry);
  }, [geometry, getMap]);

  useEffect(() => {
    if (!drawing) return;
    const map = getMap();
    if (!map) {
      setError("The map is not ready yet. Try again shortly.");
      setDrawing(false);
      return;
    }

    let draw: TerraDraw | null = null;
    try {
      draw = new TerraDraw({
        adapter: new TerraDrawMapLibreGLAdapter({ map }),
        modes: [new TerraDrawPolygonMode()],
      });
      draw.start();
      draw.setMode("polygon");
      drawRef.current = draw;
      onModeChange(true);
    } catch (cause) {
      if (draw?.enabled) draw.stop();
      setError(cause instanceof Error ? cause.message : "Unable to start polygon drawing.");
      setDrawing(false);
      return;
    }

    return () => {
      if (drawRef.current === draw) drawRef.current = null;
      if (draw?.enabled) draw.stop();
      onModeChange(false);
    };
  }, [drawing, getMap, onModeChange]);

  useEffect(() => () => {
    requestId.current += 1;
    abortRef.current?.abort();
    drawRef.current?.stop();
    drawRef.current = null;
    onModeChange(false);
  }, [onModeChange]);

  if (user?.role !== "admin") return null;

  function resetDraft() {
    setCode("");
    setName("");
    setCoordinates("");
    setGeometry(null);
    setError(null);
  }

  function discard() {
    if (savingRef.current) return;
    requestId.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    setDrawing(false);
    setOpen(false);
    resetDraft();
  }

  function reviewPolygons() {
    try {
      if (!getMap()) throw new Error("The map is not ready yet. Try again shortly.");
      let draft: SiteGeometry;
      if (coordinates.trim()) {
        draft = parseSiteGeometryCoordinates(coordinates);
      } else {
        const features = drawRef.current?.getSnapshot() ?? [];
        const polygons = features.map((feature) => {
          if (feature.geometry.type !== "Polygon") {
            throw new Error("Only Polygon areas can be drawn for a new Site.");
          }
          return feature.geometry.coordinates as Extract<SiteGeometry, { type: "Polygon" }>["coordinates"];
        });
        if (polygons.length === 0) throw new Error("Draw at least one polygon or enter polygon coordinates.");
        draft = polygons.length === 1
          ? { type: "Polygon", coordinates: polygons[0]! }
          : { type: "MultiPolygon", coordinates: polygons };
      }
      setGeometry(draft);
      if (drawRef.current && !coordinates.trim()) {
        drawRef.current.clear();
        drawRef.current.setMode("static");
      } else {
        setDrawing(false);
      }
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Enter valid Polygon areas.");
    }
  }

  async function save() {
    const current = useAuthStore.getState();
    if (savingRef.current || !geometry || !token || current.token !== token || current.sessionEpoch !== sessionEpoch || current.user?.role !== "admin") return;
    const id = ++requestId.current;
    const requestToken = token;
    const epoch = sessionEpoch;
    const abort = new AbortController();
    abortRef.current = abort;
    savingRef.current = true;
    setSaving(true);
    setError(null);
    try {
      const created = await createSite({
        code,
        name,
        geometry,
        token: requestToken,
        signal: abort.signal,
      });
      const session = useAuthStore.getState();
      if (session.token !== requestToken || session.sessionEpoch !== epoch || session.user?.role !== "admin") return;
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: siteQueryKeys.detail(created.properties.code), exact: true }),
        queryClient.invalidateQueries({ queryKey: ["sites", "viewport"] }),
        queryClient.invalidateQueries({ queryKey: dashboardQueryKeys.all }),
      ]);
      const latest = useAuthStore.getState();
      if (latest.token !== requestToken || latest.sessionEpoch !== epoch || latest.user?.role !== "admin") return;
      setDrawing(false);
      setOpen(false);
      resetDraft();
    } catch (cause) {
      if (id !== requestId.current) return;
      const session = useAuthStore.getState();
      if (session.token !== requestToken || session.sessionEpoch !== epoch) return;
      if (cause instanceof ApiClientError && cause.status === 401) {
        handleUnauthorized(cause.message, requestToken, epoch);
      } else {
        setError(cause instanceof Error ? cause.message : "Unable to create the Site.");
      }
    } finally {
      if (id === requestId.current) {
        savingRef.current = false;
        abortRef.current = null;
        setSaving(false);
      }
    }
  }

  const areaCount = geometry?.type === "MultiPolygon" ? geometry.coordinates.length : geometry ? 1 : 0;

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => {
          if (open) discard();
          else setOpen(true);
        }}
        aria-expanded={open}
        aria-controls="create-site-form"
        className="rounded-lg border border-[#CFDDE0] bg-white px-2.5 py-1.5 text-xs font-medium text-[#0F292E] hover:bg-[#EDF4F5] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0D6E6E]"
      >
        Create Site
      </button>
      {open && (
        <form
          id="create-site-form"
          className="absolute left-0 top-full z-30 mt-2 w-[min(22rem,calc(100vw-1.5rem))] space-y-3 rounded-xl border border-[#CFDDE0] bg-white p-4 text-sm shadow-xl"
          onSubmit={(event) => { event.preventDefault(); void save(); }}
        >
          <h2 className="font-semibold">Create Site</h2>
          <label className="block space-y-1">
            <span>Site code</span>
            <input required value={code} onChange={(event) => setCode(event.target.value)} disabled={saving} className="w-full rounded border border-[#9EB5BA] px-2 py-1.5 focus-visible:outline-2 focus-visible:outline-[#0D6E6E]" />
          </label>
          <label className="block space-y-1">
            <span>Site name</span>
            <input required value={name} onChange={(event) => setName(event.target.value)} disabled={saving} className="w-full rounded border border-[#9EB5BA] px-2 py-1.5 focus-visible:outline-2 focus-visible:outline-[#0D6E6E]" />
          </label>
          <div className="space-y-1">
            <button type="button" onClick={() => { setGeometry(null); setError(null); setCoordinates(""); setDrawing(true); }} disabled={drawing || saving || Boolean(geometry)} className="rounded border border-[#9EB5BA] px-2 py-1.5 font-medium focus-visible:outline-2 focus-visible:outline-[#0D6E6E]">
              {geometry ? `${areaCount} area${areaCount === 1 ? "" : "s"} preview active` : drawing ? "Drawing polygon areas" : "Start drawing polygon areas"}
            </button>
            <label className="block space-y-1">
              <span>Or enter polygon coordinates (longitude,latitude; one vertex per line; blank line between disjoint areas)</span>
              <textarea
                aria-label="Polygon coordinates"
                value={coordinates}
                onChange={(event) => {
                  setCoordinates(event.target.value);
                  setGeometry(null);
                  setError(null);
                }}
                disabled={saving}
                rows={5}
                placeholder={"99.6,7.4\n99.61,7.4\n99.61,7.41\n99.6,7.4"}
                className="w-full rounded border border-[#9EB5BA] px-2 py-1.5 font-mono text-xs focus-visible:outline-2 focus-visible:outline-[#0D6E6E]"
              />
            </label>
          </div>
          {geometry ? (
            <div className="space-y-2 rounded bg-[#EDF4F5] p-3">
              <p role="status">{areaCount} polygon area{areaCount === 1 ? "" : "s"} in unsaved draft. Review the highlighted map areas.</p>
              <button type="submit" disabled={saving} className="rounded bg-[#0B6E4F] px-3 py-2 font-medium text-white disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0D6E6E]">
                {saving ? "Saving Site…" : "Confirm and save Site"}
              </button>
              <button type="button" disabled={saving} onClick={() => {
                drawRef.current?.clear();
                if (drawRef.current) drawRef.current.setMode("polygon");
                setGeometry(null);
                setCoordinates("");
                setError(null);
              }} className="ml-2 rounded border border-[#9EB5BA] px-3 py-2 focus-visible:outline-2 focus-visible:outline-[#0D6E6E]">
                Discard areas
              </button>
            </div>
          ) : (
            <button type="button" onClick={reviewPolygons} disabled={saving} className="rounded bg-[#0B6E4F] px-3 py-2 font-medium text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0D6E6E]">
              Review polygon areas
            </button>
          )}
          <button type="button" onClick={discard} disabled={saving} className="rounded border border-[#9EB5BA] px-3 py-2 focus-visible:outline-2 focus-visible:outline-[#0D6E6E]">
            Cancel / discard
          </button>
          {error && <p role="alert" className="text-red-800">{error}</p>}
        </form>
      )}
    </div>
  );
}
