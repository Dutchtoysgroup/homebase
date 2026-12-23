import { BoardsSkeleton } from "@/components/Skeletons";
import { t } from "@/lib/teksten";

/** Borden laadt (F2): de vorm van het scherm, zodat na het laden niets verspringt. */
export default function Loading() {
  return <BoardsSkeleton titel={t("borden.titel")} label={t("staat.laden")} />;
}
