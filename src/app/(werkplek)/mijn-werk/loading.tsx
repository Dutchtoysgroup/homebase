import { MyWorkSkeleton } from "@/components/Skeletons";
import { t } from "@/lib/teksten";

/** Mijn werk laadt (F2): meteen de vorm van het scherm, zodat na het laden niets verspringt. */
export default function Loading() {
  return <MyWorkSkeleton label={t("staat.laden")} />;
}
