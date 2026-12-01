import { z } from "zod";
import type { UpdateSurveyInput } from "./api";
import type { SurveyListItem } from "./types";

export interface SurveyEditFormValues {
  surveyedOn: string;
  coverPercent: string;
  species: string;
  note: string;
  lon: string;
  lat: string;
}

export type SurveyEditField = keyof SurveyEditFormValues;
export type SurveyEditErrors = Partial<Record<SurveyEditField | "coordinates", string>>;

export function initialSurveyEditValues(item: SurveyListItem): SurveyEditFormValues {
  return {
    surveyedOn: item.surveyed_on,
    coverPercent: String(item.cover_percent),
    species: item.species.join(", "),
    note: item.note ?? "",
    lon: String(item.lon),
    lat: String(item.lat),
  };
}

function todayInThailand(): string {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone: "Asia/Bangkok",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const year = parts.find((value) => value.type === "year")?.value ?? "";
  const month = parts.find((value) => value.type === "month")?.value ?? "";
  const day = parts.find((value) => value.type === "day")?.value ?? "";
  return `${year}-${month}-${day}`;
}

function isRealDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

const coordinatesSchema = z
  .object({
    lon: z.string(),
    lat: z.string(),
  })
  .transform(({ lon, lat }, ctx) => {
    const nextLon = Number(lon);
    const nextLat = Number(lat);
    if (
      !lon.trim() ||
      !lat.trim() ||
      !Number.isFinite(nextLon) ||
      !Number.isFinite(nextLat) ||
      nextLon < -180 ||
      nextLon > 180 ||
      nextLat < -90 ||
      nextLat > 90
    ) {
      ctx.addIssue({
        code: "custom",
        message: "Enter valid longitude and latitude coordinates.",
      });
      return z.NEVER;
    }
    return { lon: nextLon, lat: nextLat };
  });

export const surveyEditFormSchema = z.object({
  surveyedOn: z
    .string()
    .refine(isRealDate, "Enter a valid survey date.")
    .refine(
      (value) => value <= todayInThailand(),
      "Survey date cannot be in the future (Thailand time).",
    ),
  coverPercent: z
    .string()
    .regex(
      /^(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/,
      "Enter cover from 0 to 100 with at most 2 decimal places.",
    )
    .transform(Number)
    .pipe(
      z
        .number()
        .finite()
        .min(0, "Enter cover from 0 to 100 with at most 2 decimal places.")
        .max(100, "Enter cover from 0 to 100 with at most 2 decimal places."),
    ),
  species: z.string().transform((value, ctx) => {
    if (!value.trim()) return [] as string[];
    const codes = value.split(",").map((code) => code.trim());
    if (codes.some((code) => !/^[A-Za-z0-9_-]+$/.test(code))) {
      ctx.addIssue({
        code: "custom",
        message: "Enter species codes separated by commas.",
      });
      return z.NEVER;
    }
    return codes;
  }),
  note: z.string().transform((value) => (value === "" ? null : value)),
  coordinates: coordinatesSchema,
});

export function buildSurveyUpdate(
  values: SurveyEditFormValues,
  item: SurveyListItem,
): { data: UpdateSurveyInput | null; errors: SurveyEditErrors } {
  const parsed = surveyEditFormSchema.safeParse({
    surveyedOn: values.surveyedOn,
    coverPercent: values.coverPercent,
    species: values.species,
    note: values.note,
    coordinates: { lon: values.lon, lat: values.lat },
  });

  if (!parsed.success) {
    const errors: SurveyEditErrors = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path[0];
      if (typeof key === "string" && !(key in errors)) {
        errors[key as keyof SurveyEditErrors] = issue.message;
      }
    }
    return { data: null, errors };
  }

  const { surveyedOn, coverPercent, species, note, coordinates } = parsed.data;
  const data: UpdateSurveyInput = {};
  if (surveyedOn !== item.surveyed_on) data.surveyed_on = surveyedOn;
  if (coverPercent !== item.cover_percent) data.cover_percent = coverPercent;
  if (species.length !== item.species.length || species.some((code, i) => code !== item.species[i])) {
    data.species = species;
  }
  if (note !== item.note) data.note = note;
  if (coordinates.lon !== item.lon || coordinates.lat !== item.lat) {
    data.lon = coordinates.lon;
    data.lat = coordinates.lat;
  }

  return {
    data: Object.keys(data).length > 0 ? data : null,
    errors: {},
  };
}
