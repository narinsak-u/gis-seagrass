import { describe, expect, it } from "vitest";
import { buildSurveyUpdate, initialSurveyEditValues, surveyEditFormSchema } from "../survey-edit-form";
import type { SurveyListItem } from "../types";

const survey: SurveyListItem = {
  id: "12",
  lon: 99.15,
  lat: 7.35,
  surveyed_on: "2025-04-01",
  cover_percent: 68,
  species: ["THHE"],
  note: "reef edge",
  created_by: null,
};

const values = initialSurveyEditValues(survey);

describe("Survey edit form", () => {
  it("sends only changed fields, uses null to clear note, and accepts no species", () => {
    expect(buildSurveyUpdate({
      ...values,
      species: "",
      note: "",
    }, survey)).toEqual({
      data: { species: [], note: null },
      errors: {},
    });
  });
  it("accepts a fractional cover value below one percent", () => {
    expect(buildSurveyUpdate({
      ...values,
      coverPercent: ".5",
    }, survey).data).toEqual({ cover_percent: 0.5 });
  });


  it("sends both coordinates when only one axis changes", () => {
    expect(buildSurveyUpdate({
      ...values,
      lon: "99.16",
    }, survey)).toEqual({
      data: { lon: 99.16, lat: 7.35 },
      errors: {},
    });
  });

  it("sends both coordinates together when moving a point on both axes", () => {
    expect(buildSurveyUpdate({
      ...values,
      lon: "99.16",
      lat: "7.36",
    }, survey).data).toEqual({ lon: 99.16, lat: 7.36 });
  });

  it("rejects invalid coordinates", () => {
    const result = buildSurveyUpdate({ ...values, lon: "bad" }, survey);
    expect(result.data).toBeNull();
    expect(result.errors).toHaveProperty("coordinates");
  });

  it.each([
    [{ ...values, surveyedOn: "2025-02-30" }, "surveyedOn"],
    [{ ...values, surveyedOn: "9999-12-31" }, "surveyedOn"],
    [{ ...values, coverPercent: "10.123" }, "coverPercent"],
    [{ ...values, coverPercent: "100.01" }, "coverPercent"],
    [{ ...values, species: "THHE, bad code" }, "species"],
  ] as const)("rejects invalid form values %#", (invalidValues, field) => {
    const result = buildSurveyUpdate(invalidValues, survey);
    expect(result.data).toBeNull();
    expect(result.errors).toHaveProperty(field);
  });

  it("validates parsed fields through surveyEditFormSchema", () => {
    const parsed = surveyEditFormSchema.safeParse({
      surveyedOn: "2025-04-01",
      coverPercent: "68.25",
      species: "THHE, CYMO",
      note: "",
      coordinates: { lon: "99.15", lat: "7.35" },
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data).toEqual({
        surveyedOn: "2025-04-01",
        coverPercent: 68.25,
        species: ["THHE", "CYMO"],
        note: null,
        coordinates: { lon: 99.15, lat: 7.35 },
      });
    }
    expect(
      surveyEditFormSchema.safeParse({
        surveyedOn: "2025-02-30",
        coverPercent: "68.25",
        species: "",
        note: "",
        coordinates: { lon: "181", lat: "7.35" },
      }).success,
    ).toBe(false);
  });

  it("reports multiple simultaneous invalid fields", () => {
    const result = buildSurveyUpdate({
      ...values,
      surveyedOn: "2025-02-30",
      lon: "181",
    }, survey);
    expect(result.data).toBeNull();
    expect(result.errors).toHaveProperty("surveyedOn");
    expect(result.errors).toHaveProperty("coordinates");
  });
});
