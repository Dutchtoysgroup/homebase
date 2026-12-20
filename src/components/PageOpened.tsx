"use client";

import { useEffect } from "react";
import { markPageOpenedAction } from "@/app/actions";
import { announceNotificationsRead } from "@/lib/notification-events";

/**
 * Een losse pagina of een item op een eigen pagina is geopend: jouw melding dat hij met je gedeeld is of dat je eraan
 * toegewezen bent, is dan gelezen (besluit 1). In de browser na het laden, zodat vooraf ophalen niets op gelezen zet.
 */
export function PageOpened({ pageId }: { pageId: string }) {
  useEffect(() => {
    void markPageOpenedAction(pageId).then(announceNotificationsRead, () => {});
  }, [pageId]);
  return null;
}
