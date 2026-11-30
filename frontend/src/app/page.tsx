import { AuthControls } from "@/src/features/auth/components/AuthControls";
import { SitesWorkspace } from "@/src/features/sites/components/SitesWorkspace";

export default function Home() {
  return <SitesWorkspace headerActions={<AuthControls />} />;
}
