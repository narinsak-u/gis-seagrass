import type { Metadata } from "next";
import { Suspense } from "react";
import { DashboardWorkspace } from "@/src/features/dashboard/components/DashboardWorkspace";

export const metadata: Metadata = {
  title: "Seagrass Monitoring — Analytics Dashboard",
  description:
    "Aggregate active seagrass Sites, Sum of Site areas, current Site status, Province totals, and Monthly cover trends.",
};

function DashboardFallback() {
  return (
    <div className="flex min-h-dvh w-full items-center justify-center bg-[#EEF4F5] p-6 text-sm text-[#436066]">
      Loading analytics dashboard…
    </div>
  );
}

export default function DashboardPage() {
  return (
    <Suspense fallback={<DashboardFallback />}>
      <DashboardWorkspace />
    </Suspense>
  );
}
