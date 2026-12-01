"use client";

export type DashboardPanelStatus = "loading" | "error" | "ready";

export function DashboardLoadingCard({ label }: { label: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex items-center gap-2 rounded-lg border border-[#E2ECEE] bg-[#FAFCFC] px-3 py-4 text-xs text-[#436066]"
    >
      <span
        aria-hidden="true"
        className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-[#0D6E6E]/25 border-t-[#0D6E6E]"
      />
      <span>{label}</span>
    </div>
  );
}

export function DashboardErrorCard({
  title,
  message,
  onRetry,
}: {
  title: string;
  message: string;
  onRetry: () => void;
}) {
  return (
    <div
      role="alert"
      className="rounded-lg border border-[#E5B8AF] bg-[#FFF8F6] p-3 text-xs text-[#5E1E11]"
    >
      <p className="font-semibold">{title}</p>
      <p className="mt-1 text-[#7A2D1D]">{message}</p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-2.5 rounded-lg bg-[#8F2F1B] px-2.5 py-1 text-xs font-medium text-white transition-colors hover:bg-[#702313] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8F2F1B]"
      >
        Retry
      </button>
    </div>
  );
}
