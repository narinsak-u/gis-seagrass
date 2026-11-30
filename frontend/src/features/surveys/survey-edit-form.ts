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

export function buildSurveyUpdate(
  values: SurveyEditFormValues,
  item: SurveyListItem,
): { data: UpdateSurveyInput | null; errors: SurveyEditErrors } {
  const errors: SurveyEditErrors = {};
  if (!isRealDate(values.surveyedOn)) {
    errors.surveyedOn = "Enter a valid survey date.";
  } else if (values.surveyedOn > todayInThailand()) {
    errors.surveyedOn = "Survey date cannot be in the future (Thailand time).";
  }

  if (!/^(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/.test(values.coverPercent)) {
    errors.coverPercent = "Enter cover from 0 to 100 with at most 2 decimal places.";
  } else {
    const cover = Number(values.coverPercent);
    if (!Number.isFinite(cover) || cover < 0 || cover > 100) {
      errors.coverPercent = "Enter cover from 0 to 100 with at most 2 decimal places.";
    }
  }

  const speciesCodes = values.species.split(",").map((code) => code.trim());
  if (values.species.trim() && speciesCodes.some((code) => !/^[A-Za-z0-9_-]+$/.test(code))) {
    errors.species = "Enter species codes separated by commas.";
  }

  let lon: number | undefined;
  let lat: number | undefined;
  const nextLon = Number(values.lon);
  const nextLat = Number(values.lat);
  const lonChanged = !values.lon.trim() || nextLon !== item.lon;
  const latChanged = !values.lat.trim() || nextLat !== item.lat;
  if (lonChanged !== latChanged) {
    errors.coordinates = "Enter both longitude and latitude to move a Survey point.";
  } else if (lonChanged) {
    lon = nextLon;
    lat = nextLat;
    if (!values.lon.trim() || !values.lat.trim() || !Number.isFinite(lon) || !Number.isFinite(lat)
      || lon < -180 || lon > 180 || lat < -90 || lat > 90) {
      errors.coordinates = "Enter valid longitude and latitude coordinates.";
    }
  }

  if (Object.keys(errors).length > 0) return { data: null, errors };

  const data: UpdateSurveyInput = {};
  if (values.surveyedOn !== item.surveyed_on) data.surveyed_on = values.surveyedOn;
  const cover = Number(values.coverPercent);
  if (cover !== item.cover_percent) data.cover_percent = cover;
  const species = values.species.trim() ? speciesCodes : [];
  if (species.length !== item.species.length || species.some((code, i) => code !== item.species[i])) {
    data.species = species;
  }
  const note = values.note === "" ? null : values.note;
  if (note !== item.note) data.note = note;
  if (lon !== undefined && lat !== undefined) {
    data.lon = lon;
    data.lat = lat;
  }
  return {
    data: Object.keys(data).length > 0 ? data : null,
    errors,
  };
}
