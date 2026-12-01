"use client";

import { useEffect, useState, type FormEvent } from "react";
import { z } from "zod";
import type { CreateSiteSurveyInput } from "../api";

function thailandToday() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
}

function isCalendarDate(value: string) {
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

const coordinate = (min: number, max: number) =>
  z.preprocess(
    (value) => typeof value === "string" && value.trim() !== "" ? Number(value) : Number.NaN,
    z.number().finite().min(min).max(max),
  );

export const surveyCreateFormSchema = z.object({
  lon: coordinate(-180, 180),
  lat: coordinate(-90, 90),
  surveyed_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(isCalendarDate, "Enter a real calendar date").refine((date) => date <= thailandToday(), "Survey date cannot be in the future (Thailand time)"),
  cover_percent: z.string().regex(/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/, "Use at most two decimal places").transform(Number).pipe(z.number().finite().min(0).max(100)),
  species: z.string().transform((value) => value.split(/[\n,]/).map((code) => code.trim()).filter(Boolean)),
  note: z.string().transform((value) => value.trim() || null),
});

interface SurveyCreateFormProps {
  mapPlacementActive: boolean;
  mapCoordinates: [number, number] | null;
  isSaving: boolean;
  error: string | null;
  onStartMapPlacement: () => void;
  onCancelMapPlacement: () => void;
  onSubmit: (survey: CreateSiteSurveyInput) => Promise<void>;
  onCancel: () => void;
}

export function SurveyCreateForm({
  mapPlacementActive,
  mapCoordinates,
  isSaving,
  error,
  onStartMapPlacement,
  onCancelMapPlacement,
  onSubmit,
  onCancel,
}: SurveyCreateFormProps) {
  const [longitude, setLongitude] = useState("");
  const [latitude, setLatitude] = useState("");
  const [surveyedOn, setSurveyedOn] = useState("");
  const [coverPercent, setCoverPercent] = useState("");
  const [species, setSpecies] = useState("");
  const [note, setNote] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    if (!mapCoordinates) return;
    setLongitude(String(mapCoordinates[0]));
    setLatitude(String(mapCoordinates[1]));
  }, [mapCoordinates]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setValidationError(null);
    const result = surveyCreateFormSchema.safeParse({
      lon: longitude,
      lat: latitude,
      surveyed_on: surveyedOn,
      cover_percent: coverPercent,
      species,
      note,
    });
    if (!result.success) {
      setValidationError(result.error.issues[0]?.message ?? "Check the Survey fields");
      return;
    }
    await onSubmit(result.data);
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-3 rounded-lg border border-[#B7D5D6] bg-white p-3" aria-label="Create Survey">
      <h3 className="text-sm font-semibold text-[#0F292E]">Record Survey</h3>
      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1 text-xs font-medium text-[#436066]">
          Survey date
          <input aria-label="Survey date" type="date" required value={surveyedOn} onChange={(event) => setSurveyedOn(event.target.value)} className="w-full rounded border border-[#CFDDE0] px-2 py-1.5 text-sm text-[#0F292E]" />
        </label>
        <label className="space-y-1 text-xs font-medium text-[#436066]">
          Cover (%)
          <input aria-label="Cover (%)" type="number" min="0" max="100" step="0.01" required value={coverPercent} onChange={(event) => setCoverPercent(event.target.value)} className="w-full rounded border border-[#CFDDE0] px-2 py-1.5 text-sm text-[#0F292E]" />
        </label>
        <label className="space-y-1 text-xs font-medium text-[#436066]">
          Longitude
          <input aria-label="Longitude" inputMode="decimal" required value={longitude} onChange={(event) => setLongitude(event.target.value)} className="w-full rounded border border-[#CFDDE0] px-2 py-1.5 text-sm text-[#0F292E]" />
        </label>
        <label className="space-y-1 text-xs font-medium text-[#436066]">
          Latitude
          <input aria-label="Latitude" inputMode="decimal" required value={latitude} onChange={(event) => setLatitude(event.target.value)} className="w-full rounded border border-[#CFDDE0] px-2 py-1.5 text-sm text-[#0F292E]" />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={mapPlacementActive ? onCancelMapPlacement : onStartMapPlacement} className="rounded border border-[#0D6E6E] px-2.5 py-1.5 text-xs font-medium text-[#0D6E6E] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0D6E6E]">
          {mapPlacementActive ? "Cancel map placement" : "Place point on map"}
        </button>
        {mapPlacementActive && <span role="status" className="text-xs text-[#436066]">Choose a point on the map, or enter coordinates above.</span>}
      </div>
      <label className="block space-y-1 text-xs font-medium text-[#436066]">
        Species codes
        <textarea aria-label="Species codes" rows={2} value={species} onChange={(event) => setSpecies(event.target.value)} placeholder="One code per line or comma-separated; leave blank for none" className="w-full rounded border border-[#CFDDE0] px-2 py-1.5 text-sm text-[#0F292E]" />
      </label>
      <label className="block space-y-1 text-xs font-medium text-[#436066]">
        Note (optional)
        <textarea aria-label="Note (optional)" rows={2} value={note} onChange={(event) => setNote(event.target.value)} className="w-full rounded border border-[#CFDDE0] px-2 py-1.5 text-sm text-[#0F292E]" />
      </label>
      {(validationError || error) && <p role="alert" className="text-xs text-[#8F2F1B]">{validationError ?? error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" disabled={isSaving} onClick={onCancel} className="rounded px-3 py-1.5 text-xs text-[#436066] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0D6E6E]">Cancel</button>
        <button type="submit" disabled={isSaving} className="rounded bg-[#0D6E6E] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0D6E6E]">{isSaving ? "Saving Survey…" : "Save Survey"}</button>
      </div>
    </form>
  );
}
