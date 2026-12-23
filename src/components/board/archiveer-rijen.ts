"use client";

import { archiveRowAction, unarchiveRowAction } from "@/app/actions";
import { opslaan } from "@/components/opslaan";
import { showToast } from "@/components/Toast";
import { undoStep, type DatabaseApi } from "@/components/database/useDatabase";
import { newBatchId } from "@/lib/activity-model";
import type { Row } from "@/lib/db-model";
import { withRealId } from "@/lib/optimistisch";
import { t } from "@/lib/teksten";

/** De items zijn meteen weg (F6, BO-8); wat de server weigert, komt bij het herladen terug. Lukt niets: terug met Opnieuw. */
export function archiveerRijen(api: DatabaseApi, rows: Row[], onClear: () => void) {
  const ids = new Set(rows.map((r) => r.id));
  const before = api.data?.rows ?? [];
  // Besluit 13: samen één bulkactie in het activiteitenlog, ook na herladen in één stap terug.
  const batchId = newBatchId();
  onClear();
  void opslaan({
    apply: () => api.editRows((cur) => cur.filter((r) => !ids.has(r.id))),
    send: async () => {
      const done: { id: string; prev: string | null }[] = [];
      for (const r of rows) {
        try {
          const res = await withRealId(r.id, (id) => archiveRowAction(id, batchId));
          if (res) done.push({ id: r.id, prev: res.previousGroupId });
        } catch {
          /* overslaan: geen recht of al weg */
        }
      }
      return done;
    },
    failure: (done) => !done.length && "",
    commit: (done) => {
      void api.reload(true);
      const stepId = api.remember({
        label: t("ongedaanBord.items", { n: done.length }),
        run: async () => {
          const back = newBatchId();
          await Promise.all(done.map((d) => unarchiveRowAction(d.id, d.prev, back)));
          return { restored: done.length, skipped: 0, reload: true };
        },
      });
      showToast(t("bulk.gearchiveerd", { n: done.length }), {
        action: { label: t("ongedaan"), run: () => undoStep(api, stepId) },
      });
    },
    revert: () => api.editRows((cur) => {
      const have = new Set(cur.map((r) => r.id));
      const back = before.filter((r) => ids.has(r.id) && !have.has(r.id));
      // Terug op de plek waar ze stonden; wat er intussen bij kwam, blijft achteraan.
      const place = new Map(before.map((r, i) => [r.id, i]));
      const at = (r: Row) => place.get(r.id) ?? Number.MAX_SAFE_INTEGER;
      return [...cur, ...back].sort((a, b) => at(a) - at(b));
    }),
  });
}
