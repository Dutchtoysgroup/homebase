import { requireUser } from "@/lib/session";
import { t } from "@/lib/teksten";
import { Capture } from "./Capture";

export const metadata = { title: t("snel.titel") };

export default async function CapturePage() {
  await requireUser();
  return <Capture />;
}
