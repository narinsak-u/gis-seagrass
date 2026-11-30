import type { QueryClient } from "@tanstack/react-query";
import { invalidateSiteQueries } from "@/src/features/sites/hooks/site-detail-query";

export async function invalidateSurveyMutationQueries(
  client: QueryClient,
  siteCode: string,
  sessionEpoch: number,
): Promise<void> {
  await Promise.all([
    client.invalidateQueries({
      queryKey: ["surveys", "history", sessionEpoch, siteCode],
    }),
    invalidateSiteQueries(client, siteCode),
  ]);
}
