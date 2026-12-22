"use client";

import { useLab } from "@/components/Labs";
import { NotesSkeleton } from "@/components/Skeletons";
import { t } from "@/lib/teksten";

/** Notities & taken laadt (F2): meteen de drie kolommen, zodat na het laden niets verspringt. */
export default function Loading() {
  return <NotesSkeleton label={t("staat.laden")} alleenNotities={useLab("alleen-notities")} />;
}
