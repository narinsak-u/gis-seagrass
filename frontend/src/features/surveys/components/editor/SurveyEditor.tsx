"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ApiClientError } from "@/src/lib/api";
import { useAuthStore } from "@/src/features/auth/auth-store";
import { updateSurvey } from "../../api";
import {
  buildSurveyUpdate,
  initialSurveyEditValues,
  type SurveyEditErrors,
  type SurveyEditField,
  type SurveyEditFormValues,
} from "../../survey-edit-form";
import { invalidateSurveyMutationQueries } from "../../hooks/survey-mutation-query";
import type { SurveyListItem } from "../../types";

interface SurveyEditorProps {
  item: SurveyListItem;
  siteCode: string;
}

const fieldLabels: Record<SurveyEditField, string> = {
  surveyedOn: "Survey date",
  coverPercent: "Cover percent",
  species: "Species codes",
  note: "Note",
  lon: "Longitude",
  lat: "Latitude",
};

function inputClass(invalid: boolean): string {
  return `mt-1 w-full rounded-md border ${invalid ? "border-[#B42318]" : "border-[#CFDDE0]"} bg-white px-2 py-1.5 text-xs text-[#0F292E] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0D6E6E]`;
}

export function SurveyEditor({ item, siteCode }: SurveyEditorProps) {
  const token = useAuthStore((state) => state.token);
  const sessionEpoch = useAuthStore((state) => state.sessionEpoch);
  const user = useAuthStore((state) => state.user);
  const handleUnauthorized = useAuthStore((state) => state.handleUnauthorized);
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<SurveyEditFormValues>(() => initialSurveyEditValues(item));
  const [errors, setErrors] = useState<SurveyEditErrors>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  useEffect(() => {
    setOpen(false);
    setSaveError(null);
    setErrors({});
  }, [token, sessionEpoch]);
  const [isSaving, setIsSaving] = useState(false);
  const [noChanges, setNoChanges] = useState(false);

  if (user?.role !== "admin") return null;

  function openEditor() {
    setValues(initialSurveyEditValues(item));
    setErrors({});
    setSaveError(null);
    setNoChanges(false);
    setOpen(true);
  }

  function change<K extends SurveyEditField>(field: K, value: SurveyEditFormValues[K]) {
    setValues((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined, coordinates: undefined }));
    setSaveError(null);
    setNoChanges(false);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSaving) return;
    const result = buildSurveyUpdate(values, item);
    setErrors(result.errors);
    setSaveError(null);
    if (!result.data) {
      setNoChanges(Object.keys(result.errors).length === 0);
      return;
    }

    const session = useAuthStore.getState();
    const requestToken = session.token;
    const requestEpoch = session.sessionEpoch;
    if (!requestToken || session.user?.role !== "admin") return;
    setIsSaving(true);
    try {
      await updateSurvey({ id: item.id, data: result.data, token: requestToken });
      const current = useAuthStore.getState();
      if (current.token !== requestToken || current.sessionEpoch !== requestEpoch) return;
      await invalidateSurveyMutationQueries(queryClient, siteCode, requestEpoch);
      const latest = useAuthStore.getState();
      if (latest.token !== requestToken || latest.sessionEpoch !== requestEpoch) return;
      setOpen(false);
    } catch (error) {
      if (error instanceof ApiClientError && error.status === 401) {
        handleUnauthorized(error.message, requestToken, requestEpoch);
      }
      const current = useAuthStore.getState();
      if (current.token === requestToken && current.sessionEpoch === requestEpoch) {
        setSaveError(error instanceof Error ? error.message : "Unable to update this Survey.");
      }
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div className="flex basis-full flex-wrap justify-end gap-2 sm:basis-auto">
      <button
        type="button"
        onClick={openEditor}
        className="rounded-md border border-[#CFDDE0] bg-white px-2 py-1 text-[11px] font-medium text-[#0F292E] hover:bg-[#E7F1F2] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0D6E6E]"
        aria-label={`Edit survey ${item.survey_ref ?? item.id}`}
      >
        Edit
      </button>
      {open && (
        <div className="mt-2 w-full basis-full rounded-lg border border-[#CFDDE0] bg-white p-3">
          <form aria-label={`Edit survey ${item.survey_ref ?? item.id}`} onSubmit={save} noValidate>
            <h3 className="font-semibold text-[#0F292E]">Edit Survey</h3>
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="text-[11px] font-medium text-[#436066]">
                {fieldLabels.surveyedOn}
                <input
                  type="date"
                  value={values.surveyedOn}
                  aria-invalid={Boolean(errors.surveyedOn)}
                  aria-describedby={errors.surveyedOn ? "survey-edit-date-error" : undefined}
                  onChange={(event) => change("surveyedOn", event.currentTarget.value)}
                  className={inputClass(Boolean(errors.surveyedOn))}
                />
                {errors.surveyedOn && <span id="survey-edit-date-error" className="text-[#B42318]">{errors.surveyedOn}</span>}
              </label>
              <label className="text-[11px] font-medium text-[#436066]">
                {fieldLabels.coverPercent}
                <input
                  type="text"
                  inputMode="decimal"
                  value={values.coverPercent}
                  aria-invalid={Boolean(errors.coverPercent)}
                  aria-describedby={errors.coverPercent ? "survey-edit-cover-error" : undefined}
                  onChange={(event) => change("coverPercent", event.currentTarget.value)}
                  className={inputClass(Boolean(errors.coverPercent))}
                />
                {errors.coverPercent && <span id="survey-edit-cover-error" className="text-[#B42318]">{errors.coverPercent}</span>}
              </label>
              <label className="text-[11px] font-medium text-[#436066] sm:col-span-2">
                {fieldLabels.species} (comma-separated; leave empty for none)
                <input
                  type="text"
                  value={values.species}
                  aria-invalid={Boolean(errors.species)}
                  aria-describedby={errors.species ? "survey-edit-species-error" : undefined}
                  onChange={(event) => change("species", event.currentTarget.value)}
                  className={inputClass(Boolean(errors.species))}
                />
                {errors.species && <span id="survey-edit-species-error" className="text-[#B42318]">{errors.species}</span>}
              </label>
              <label className="text-[11px] font-medium text-[#436066] sm:col-span-2">
                {fieldLabels.note}
                <textarea
                  rows={2}
                  value={values.note}
                  onChange={(event) => change("note", event.currentTarget.value)}
                  className={inputClass(false)}
                />
              </label>
              <label className="text-[11px] font-medium text-[#436066]">
                {fieldLabels.lon}
                <input
                  type="text"
                  inputMode="decimal"
                  value={values.lon}
                  aria-invalid={Boolean(errors.coordinates)}
                  aria-describedby={errors.coordinates ? "survey-edit-coordinates-error" : undefined}
                  onChange={(event) => change("lon", event.currentTarget.value)}
                  className={inputClass(Boolean(errors.coordinates))}
                />
              </label>
              <label className="text-[11px] font-medium text-[#436066]">
                {fieldLabels.lat}
                <input
                  type="text"
                  inputMode="decimal"
                  value={values.lat}
                  aria-invalid={Boolean(errors.coordinates)}
                  aria-describedby={errors.coordinates ? "survey-edit-coordinates-error" : undefined}
                  onChange={(event) => change("lat", event.currentTarget.value)}
                  className={inputClass(Boolean(errors.coordinates))}
                />
              </label>
              {errors.coordinates && (
                <p id="survey-edit-coordinates-error" className="text-[11px] text-[#B42318] sm:col-span-2" role="alert">
                  {errors.coordinates}
                </p>
              )}
            </div>
            {saveError && <p role="alert" className="mt-2 text-xs text-[#B42318]">{saveError}</p>}
            {noChanges && <p role="status" className="mt-2 text-xs text-[#436066]">No changes to save.</p>}
            <div className="mt-3 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                disabled={isSaving}
                onClick={() => setOpen(false)}
                className="rounded-md border border-[#CFDDE0] px-3 py-1.5 text-xs disabled:opacity-60"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="rounded-md bg-[#0D6E6E] px-3 py-1.5 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isSaving ? "Saving…" : "Save changes"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
