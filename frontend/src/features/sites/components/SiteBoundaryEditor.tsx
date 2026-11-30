"use client";

import { useEffect, useRef, useState } from "react";
import type * as maplibregl from "maplibre-gl";
import { TerraDraw, TerraDrawPolygonMode, TerraDrawSelectMode } from "terra-draw";
import { TerraDrawMapLibreGLAdapter } from "terra-draw-maplibre-gl-adapter";
import type { SiteGeometry } from "../types";

type PolygonGeometry = Extract<SiteGeometry, { type: "Polygon" }>;
type PolygonCoordinates = PolygonGeometry["coordinates"];

interface SiteBoundaryEditorProps {
  getMap: () => maplibregl.Map | null;
  geometry: SiteGeometry;
  saving: boolean;
  error: string | null;
  conflictGeometry: SiteGeometry | null;
  conflictVersion: number | null;
  conflictPending: boolean;
  onSave: (geometry: SiteGeometry) => void;
  onCancel: () => void;
  onKeepDraft: () => void;
  onUseCurrentBoundary: () => void;
  onReloadCurrent: () => void;
}

export function SiteBoundaryEditor({
  getMap,
  geometry,
  saving,
  error,
  conflictGeometry,
  conflictVersion,
  conflictPending,
  onSave,
  onCancel,
  onKeepDraft,
  onUseCurrentBoundary,
  onReloadCurrent,
}: SiteBoundaryEditorProps) {
  const initialGeometry = useRef(geometry);
  const [draft, setDraft] = useState<SiteGeometry>(geometry);
  const [editorError, setEditorError] = useState<string | null>(null);
  const changed = JSON.stringify(draft) !== JSON.stringify(initialGeometry.current);

  useEffect(() => {
    const map = getMap();
    if (!map) {
      setEditorError("The map is not ready. Close this editor and try again.");
      return;
    }

    const polygonParts = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
    const partIds = polygonParts.map((_, index) => `site-boundary-part-${index}`);
    const draw = new TerraDraw({
      adapter: new TerraDrawMapLibreGLAdapter({ map }),
      modes: [
        new TerraDrawPolygonMode(),
        new TerraDrawSelectMode({
          styles: {
            selectedPolygonColor: "#E69832",
            selectedPolygonFillOpacity: 0.4,
            selectedPolygonOutlineColor: "#8F2F1B",
            selectedPolygonOutlineWidth: 3,
          },
          flags: {
            polygon: {
              feature: {
                draggable: true,
                coordinates: {
                  draggable: true,
                  midpoints: { draggable: true },
                  deletable: true,
                },
              },
            },
          },
        }),
      ],
    });
    draw.start();
    const validation = draw.addFeatures(polygonParts.map((coordinates, index) => ({
      id: partIds[index],
      type: "Feature" as const,
      geometry: { type: "Polygon" as const, coordinates },
      properties: { mode: "polygon" },
    })));
    if (validation.length !== polygonParts.length || validation.some((entry) => !entry.valid)) {
      setEditorError("One or more boundary parts cannot be safely opened for editing.");
      draw.stop();
      return;
    }

    const onChange = () => {
      const features = draw.getSnapshot();
      const featureById = new Map(features.map((feature) => [feature.id, feature] as const));
      const parts = partIds.map((id) => featureById.get(id));
      const coordinates: PolygonCoordinates[] = [];
      for (const part of parts) {
        if (!part || part.geometry.type !== "Polygon") {
          setEditorError("Keep every Polygon part in the draft; cancel to discard incomplete edits.");
          return;
        }
        // Site geometries are validated 2D pairs; TerraDraw edits them on the 2D map.
        coordinates.push(part.geometry.coordinates as PolygonCoordinates);
      }
      setEditorError(null);
      setDraft(geometry.type === "Polygon"
        ? { type: "Polygon", coordinates: coordinates[0] }
        : { type: "MultiPolygon", coordinates });
    };
    draw.on("change", onChange);
    draw.setMode("select");

    return () => {
      draw.off("change", onChange);
      draw.stop();
    };
  }, [getMap, geometry]);

  function cancel() {
    if (changed && !window.confirm("Discard the unsaved boundary changes?")) return;
    onCancel();
  }

  return (
    <section aria-label="Edit Site boundary" className="mt-3 space-y-3 rounded-lg border border-[#86B9BA] bg-[#F6FBFB] p-3">
      <div>
        <h3 className="font-semibold text-[#0F292E]">Edit Site boundary</h3>
        <p className="mt-1 text-[#436066]">
          Drag the boundary or its vertices to create a draft. All {geometry.type === "MultiPolygon" ? `${geometry.coordinates.length} Polygon parts` : "of the Polygon"} are preserved; the saved boundary remains unchanged until you confirm Save.
        </p>
      </div>
      {(editorError || error) && (
        <p role="alert" className="rounded-lg border border-[#E5B8AF] bg-[#FFF8F6] p-2.5 text-[#5E1E11]">
          {editorError ?? error}
        </p>
      )}
      {conflictVersion !== null && conflictGeometry && (
        <div className="space-y-2 rounded-lg border border-[#E5B8AF] bg-[#FFF8F6] p-2.5 text-[#5E1E11]">
          <p>
            Current boundary loaded (version {conflictVersion}): {conflictGeometry.type === "MultiPolygon" ? `${conflictGeometry.coordinates.length} Polygon parts` : "1 Polygon part"}. Your draft is unchanged.
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={onKeepDraft} disabled={saving} className="rounded-lg border border-[#8F2F1B]/30 bg-white px-2.5 py-1 text-xs font-semibold">
              Keep my draft
            </button>
            <button
              type="button"
              onClick={() => {
                initialGeometry.current = conflictGeometry;
                setDraft(conflictGeometry);
                setEditorError(null);
                onUseCurrentBoundary();
              }}
              disabled={saving}
              className="rounded-lg border border-[#8F2F1B]/30 bg-white px-2.5 py-1 text-xs font-semibold"
            >
              Use current boundary
            </button>
          </div>
        </div>
      )}
      {conflictPending && conflictVersion === null && (
        <button type="button" onClick={onReloadCurrent} disabled={saving} className="rounded-lg border border-[#8F2F1B]/30 bg-white px-2.5 py-1 text-xs font-semibold">
          Reload current boundary
        </button>
      )}
      {saving && <p role="status" aria-live="polite" className="text-[#436066]">Saving boundary…</p>}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => {
            if (window.confirm("Save this Site boundary? Linked Surveys must remain within 50 meters.")) {
              onSave(draft);
            }
          }}
          disabled={!changed || Boolean(editorError) || saving || conflictPending}
          className="rounded-lg bg-[#0D6E6E] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0A5858] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0D6E6E]"
        >
          {saving ? "Saving…" : "Save boundary"}
        </button>
        <button
          type="button"
          onClick={cancel}
          disabled={saving}
          className="rounded-lg border border-[#CFDDE0] bg-white px-3 py-1.5 text-xs font-medium text-[#0F292E] disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0D6E6E]"
        >
          Cancel
        </button>
      </div>
    </section>
  );
}
