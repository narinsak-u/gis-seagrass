"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAuthStore } from "@/src/features/auth/auth-store";
import { ApiClientError } from "@/src/lib/api";
import { invalidateSiteQueries } from "@/src/features/sites/hooks/site-detail-query";
import { deleteSurvey } from "../api";
import { surveyQueryKeys } from "../hooks/survey-history-query";

interface DeleteSurveyControlProps {
  id: string;
  siteCode: string;
  surveyedOn: string;
}

export function DeleteSurveyControl({ id, siteCode, surveyedOn }: DeleteSurveyControlProps) {
  const role = useAuthStore((state) => state.user?.role);
  const handleUnauthorized = useAuthStore((state) => state.handleUnauthorized);
  const queryClient = useQueryClient();
  const [isDeleting, setIsDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (role !== "admin") return null;

  async function confirmDelete() {
    const session = useAuthStore.getState();
    if (session.user?.role !== "admin" || !session.token || isDeleting) return;
    if (!window.confirm(`Permanently delete the Survey dated ${surveyedOn}?`)) return;

    const requestToken = session.token;
    const requestEpoch = session.sessionEpoch;
    setError(null);
    setIsDeleting(true);
    try {
      await deleteSurvey({ id, token: requestToken });
      const current = useAuthStore.getState();
      if (current.token !== requestToken || current.sessionEpoch !== requestEpoch) return;
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: surveyQueryKeys.historyPrefix(requestEpoch, siteCode) }),
        invalidateSiteQueries(queryClient, siteCode),
      ]);
    } catch (failure) {
      if (failure instanceof ApiClientError && failure.status === 401) {
        handleUnauthorized(failure.message, requestToken, requestEpoch);
        return;
      }
      const current = useAuthStore.getState();
      if (current.token !== requestToken || current.sessionEpoch !== requestEpoch) return;
      setError(failure instanceof ApiClientError && failure.status === 403
        ? "Forbidden: your account cannot delete this Survey."
        : failure instanceof Error
          ? failure.message
          : "Unable to delete the Survey. Try again.");
    } finally {
      const current = useAuthStore.getState();
      if (current.token === session.token && current.sessionEpoch === session.sessionEpoch) {
        setIsDeleting(false);
      }
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        aria-label={`Delete Survey dated ${surveyedOn}`}
        disabled={isDeleting}
        onClick={confirmDelete}
        className="rounded-lg border border-[#E5B8AF] bg-white px-2.5 py-1 text-[11px] font-medium text-[#8F2F1B] transition-colors hover:bg-[#FFF8F6] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8F2F1B]"
      >
        {isDeleting ? "Deleting…" : "Delete Survey"}
      </button>
      {error && <p role="alert" data-testid="survey-delete-error" className="text-[11px] text-[#8F2F1B]">{error}</p>}
    </div>
  );
}
