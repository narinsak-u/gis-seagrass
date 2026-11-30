import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { siteQueryKeys } from "@/src/features/sites/hooks/site-detail-query";
import { surveyQueryKeys } from "../hooks/survey-history-query";
import { invalidateSurveyMutationQueries } from "../hooks/survey-mutation-query";

describe("Survey mutation cache invalidation", () => {
  it("refreshes all loaded history page sizes and the affected Site reads only", async () => {
    const client = new QueryClient();
    const affectedHistory = surveyQueryKeys.history(4, "TRG-001", 10);
    const anotherPageSize = surveyQueryKeys.history(4, "TRG-001", 20);
    const anotherSession = surveyQueryKeys.history(5, "TRG-001", 10);
    const otherSite = surveyQueryKeys.history(4, "PAN-001", 10);
    const viewport = ["sites", "viewport", "bounds"] as const;
    const dashboardSummary = ["dashboard", "summary", "all", "default", "default"] as const;
    for (const key of [affectedHistory, anotherPageSize, anotherSession, otherSite,
      siteQueryKeys.detail("TRG-001"), siteQueryKeys.detail("PAN-001"), viewport, dashboardSummary]) {
      client.setQueryData(key, {});
    }

    await invalidateSurveyMutationQueries(client, "TRG-001", 4);

    expect(client.getQueryState(affectedHistory)?.isInvalidated).toBe(true);
    expect(client.getQueryState(anotherPageSize)?.isInvalidated).toBe(true);
    expect(client.getQueryState(siteQueryKeys.detail("TRG-001"))?.isInvalidated).toBe(true);
    expect(client.getQueryState(viewport)?.isInvalidated).toBe(true);
    expect(client.getQueryState(dashboardSummary)?.isInvalidated).toBe(true);
    expect(client.getQueryState(anotherSession)?.isInvalidated).toBe(false);
    expect(client.getQueryState(otherSite)?.isInvalidated).toBe(false);
    expect(client.getQueryState(siteQueryKeys.detail("PAN-001"))?.isInvalidated).toBe(false);
    client.clear();
  });
});
