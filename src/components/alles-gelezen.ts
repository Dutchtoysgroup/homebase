"use client";

import { markNotificationsRead, markNotificationsUnreadAction } from "@/app/actions";
import { announceNotificationsRead } from "@/lib/notification-events";
import { t } from "@/lib/teksten";
import { offerUndo } from "./UndoLayer";
import { opslaan } from "./opslaan";

/**
 * Alles gelezen, in de bel en in de Inbox (IB-11). Meteen zichtbaar; mislukt het, dan staat alles weer zoals het was met
 * "Niet opgeslagen · Opnieuw". De server zegt welke meldingen hij gelezen maakte (ook die nog niet in de lijst stonden),
 * zodat Ongedaan maken precies die weer ongelezen zet.
 */
export function allesGelezen({ apply, revert, scope, teruggezet }: {
  apply: () => void;
  revert: () => void;
  scope?: string;
  /** Na Ongedaan maken: deze meldingen zijn weer ongelezen. */
  teruggezet?: (ids: string[]) => void;
}) {
  return opslaan<string[]>({
    key: "meldingen:alles-gelezen",
    apply,
    revert,
    send: () => markNotificationsRead(),
    commit: (ids) => {
      announceNotificationsRead(1);
      if (!ids.length) return;
      offerUndo(ids.length === 1 ? t("ongedaan.allesGelezenEen") : t("ongedaan.allesGelezen", { n: ids.length }), {
        label: t("ongedaan.allesTerug"),
        scope,
        run: async () => {
          for (let i = 0; i < ids.length; i += 100) await markNotificationsUnreadAction(ids.slice(i, i + 100));
          teruggezet?.(ids);
          announceNotificationsRead(1);
          return { restored: ids.length, skipped: 0, reload: true };
        },
      });
    },
  });
}
