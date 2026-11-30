import { afterEach, describe, expect, it, vi } from "vitest";
import { apiClient } from "@/src/lib/api";
import { createSiteSurvey } from "../api";
import { surveyCreateFormSchema } from "../components/SurveyCreateForm";

afterEach(() => vi.restoreAllMocks());

const validSurvey = {
  lon: "99.5",
  lat: "7.5",
  surveyed_on: "2024-03-08",
  cover_percent: "42.25",
  species: "",
  note: "",
};

describe("Survey creation form validation", () => {
  it("accepts finite WGS84 coordinates, two-decimal cover, and no species", () => {
    expect(surveyCreateFormSchema.parse(validSurvey)).toEqual({
      lon: 99.5,
      lat: 7.5,
      surveyed_on: "2024-03-08",
      cover_percent: 42.25,
      species: [],
      note: null,
    });
  });
  it("accepts a leading decimal for cover", () => {
    expect(surveyCreateFormSchema.parse({
      ...validSurvey,
      cover_percent: ".5",
    }).cover_percent).toBe(0.5);
  });

  it.each([
    { ...validSurvey, surveyed_on: "2999-01-01" },
    { ...validSurvey, lon: "181" },
    { ...validSurvey, lat: "" },
    { ...validSurvey, surveyed_on: "2024-02-30" },
    { ...validSurvey, cover_percent: "42.251" },
    { ...validSurvey, cover_percent: "100.01" },
  ])("rejects invalid Survey values %#", (survey) => {
    expect(surveyCreateFormSchema.safeParse(survey).success).toBe(false);
  });

  it("splits entered species codes without requiring a frontend catalog", () => {
    expect(surveyCreateFormSchema.parse({
      ...validSurvey,
      species: "THAL\n  HALO  , CYMO",
    }).species).toEqual(["THAL", "HALO", "CYMO"]);
  });
});

describe("createSiteSurvey", () => {
  it("sends a Site-scoped authorized write and parses the returned Site status", async () => {
    const response = {
      id: "42",
      lon: 99.5,
      lat: 7.5,
      surveyed_on: "2024-03-08",
      cover_percent: 42.25,
      species: [],
      note: null,
      siteStatus: "good",
    };
    const request = vi.spyOn(apiClient, "request").mockResolvedValue({
      status: 201,
      data: response,
    } as never);

    const result = await createSiteSurvey({
      code: "TRG 01/A",
      token: "admin-token",
      survey: {
        lon: 99.5,
        lat: 7.5,
        surveyed_on: "2024-03-08",
        cover_percent: 42.25,
        species: [],
        note: null,
      },
    });

    expect(request).toHaveBeenCalledWith(expect.objectContaining({
      method: "POST",
      url: "/sites/TRG%2001%2FA/surveys",
      data: {
        lon: 99.5,
        lat: 7.5,
        surveyed_on: "2024-03-08",
        cover_percent: 42.25,
        species: [],
        note: null,
      },
      headers: { Authorization: "Bearer admin-token" },
    }));
    expect(result).toEqual(response);
  });

  it("rejects a write response without derived Site status", async () => {
    vi.spyOn(apiClient, "request").mockResolvedValue({
      status: 201,
      data: { id: "42", lon: 99.5, lat: 7.5 },
    } as never);

    await expect(createSiteSurvey({
      code: "TRG-001",
      token: "admin-token",
      survey: {
        lon: 99.5,
        lat: 7.5,
        surveyed_on: "2024-03-08",
        cover_percent: 42.25,
        species: [],
        note: null,
      },
    })).rejects.toMatchObject({ code: "INVALID_API_RESPONSE" });
  });
});
