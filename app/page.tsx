import { WorkbenchClient } from "@/components/workbench/WorkbenchClient";
import { getRuntimeImageSettings } from "@/lib/db";
import { workbenchImageDefaults } from "@/lib/image-options";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default function HomePage() {
  return <WorkbenchClient defaults={workbenchImageDefaults(getRuntimeImageSettings())} />;
}
