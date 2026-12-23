"use client";

import { useEffect, useState } from "react";
import { createShotAction } from "@/app/photo-shots";
import { Camera, Archive, ArrowRightLeft, PenLine, Trash2, X } from "lucide-react";
import { archiveRowAction, unarchiveRowAction } from "@/app/actions";
import { isComputed, type Option, type Property, type PropValue, type Row } from "@/lib/db-model";
import type { People } from "@/components/database/cells";
import { undoStep, type DatabaseApi } from "@/components/database/useDatabase";
import { Popover } from "@/components/database/Popover";
import { showToast } from "@/components/Toast";
import { opslaan } from "@/components/opslaan";
import { withRealId } from "@/lib/optimistisch";
import { t } from "@/lib/teksten";
import { newBatchId } from "@/lib/activity-model";
import { BoardCell } from "./cells";

/**
 * Meerdere items tegelijk (2.1), zoals in Monday: een balk onderin zodra je items aanvinkt. Eén waarde voor allemaal
 * invullen, naar een andere groep zetten, archiveren of verwijderen; alles met Ongedaan maken.
 */
export function BulkBar({
  boardId,
  api,
  rows,
  columns,
  readOnly,
  people,
  groupProp,
  groups,
  subitems,
  onClear,
}: {
  boardId: string;
  api: DatabaseApi;
  /** De geselecteerde items. */
  rows: Row[];
  columns: Property[];
  readOnly: Set<string>;
  people: People;
  groupProp: Property;
  /** Groepen waar je items naartoe mag zetten. */
  groups: Option[];
  subitems: Map<string, Row[]>;
  onClear: () => void;
}) {
  const [column, setColumn] = useState<string>("");
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClear();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClear]);

  const n = rows.length;
  const editable = columns.filter((c) => !isComputed(c.type) && !readOnly.has(c.id) && c.type !== "timeTracking" && c.type !== "files" && c.id !== groupProp.id);
  const target = editable.find((c) => c.id === column);

  /** Dezelfde waarde bij alle geselecteerde items: één stap, met Ongedaan maken naar de oude waarden. */
  const setAll = (prop: Property, value: PropValue, message: string) => {
    const { stepId } = api.batch(t("ongedaanBord.bulk", { n }), () => {
      for (const r of rows) void api.updateRow(r.id, { props: { [prop.id]: value } });
    });
    showToast(message, { action: { label: t("ongedaan"), run: () => undoStep(api, stepId) } });
  };

  /** De items zijn meteen weg (F6, BO-8); wat de server weigert, komt bij het herladen terug. Lukt niets: terug met Opnieuw. */
  const archive = () => {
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
  };

  /** Besluit 47: geen vraag vooraf; het is één stap, terug met de melding of Ctrl+Z. */
  const remove = () => {
    const ids = rows.flatMap((r) => [r.id, ...(subitems.get(r.id) ?? []).map((c) => c.id)]);
    // Items met hun subitems: samen één stap.
    const { stepId } = api.batch(t("ongedaanBord.items", { n }), () => {
      for (const id of ids) void api.removeRow(id);
    });
    onClear();
    showToast(t("bulk.verwijderd", { n }), { action: { label: t("ongedaan"), run: () => undoStep(api, stepId) } });
  };

  return (
    <div className="bulk-bar" role="region" aria-label={t("bulk.balk")}>
      <span className="bulk-count">
        <b>{n}</b> {n === 1 ? t("bulk.item") : t("bulk.items")}
      </span>
      <Popover label={t("bulk.aanpassen")} triggerClassName="btn ghost small" trigger={<><PenLine aria-hidden /> {t("bulk.aanpassen")}</>} width={300} onClose={() => setColumn("")}>
        {(close) => (
          <div className="bulk-edit">
            <label>
              {t("bulk.kolom")}
              <select value={column} onChange={(e) => setColumn(e.target.value)} autoFocus>
                <option value="">{t("bulk.kiesKolom")}</option>
                {editable.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
            {target && (
              <div className="bulk-value">
                <span className="muted small">{t("bulk.nieuweWaarde", { n })}</span>
                <div className="bulk-cell">
                  <BoardCell
                    column={target}
                    value={null}
                    people={people}
                    editable
                    onChange={(v) => {
                      setAll(target, v, t("bulk.aangepast", { n, wat: target.name }));
                      // Keuzes met één waarde zijn meteen klaar; bij meerdere (personen, meerkeuze) blijft het open.
                      if (!Array.isArray(v)) close();
                    }}
                    onCreateOption={(name) => api.createOption(target.id, name)}
                  />
                </div>
                <button type="button" className="btn ghost small" onClick={() => (setAll(target, null, t("bulk.aangepast", { n, wat: target.name })), close())}>
                  {t("bulk.leegmaken")}
                </button>
              </div>
            )}
          </div>
        )}
      </Popover>
      {groups.length > 0 && (
        <Popover label={t("bulk.verplaatsen")} triggerClassName="btn ghost small" trigger={<><ArrowRightLeft aria-hidden /> {t("bulk.verplaatsen")}</>} width={220}>
          {(close) => (
            <div className="menu">
              {groups.map((g) => (
                <button key={g.id} type="button" className="menu-item" onClick={() => (close(), setAll(groupProp, g.id, t("bulk.verplaatst", { n, groep: g.name || "Naamloos" })))}>
                  <span className={`rel-dot c-${g.color}`} aria-hidden /> {g.name || "Naamloos"}
                </button>
              ))}
            </div>
          )}
        </Popover>
      )}
      {n >= 2 && n <= 50 && <Popover label={t("foto.bundel")} triggerClassName="btn ghost small"
        trigger={<><Camera aria-hidden /> {t("foto.bundel")}</>} width={310}>
        {close => <form className="pop-form" onSubmit={e => {
          e.preventDefault();
          const title = String(new FormData(e.currentTarget).get("title"));
          const rowIds = rows.map(r => r.id);
          // Meteen klaar; mislukt het, dan bewaart Opnieuw dezelfde bundel met dezelfde naam.
          void opslaan({
            apply: () => (close(), onClear()),
            send: async () => createShotAction({ boardId, title, rowIds: (await Promise.all(rowIds.map(id => withRealId(id, async echt => echt)))).filter(id => id !== undefined) }),
            commit: () => showToast(t("foto.toegevoegd")),
            revert: () => {},
          });
        }}>
          <label>{t("foto.naam")}<input className="pop-input" autoFocus required maxLength={160} name="title" /></label>
          <p className="muted pop-note">{t("foto.bewaar")}</p>
          <button className="btn primary" >{t("foto.samen", { aantal: n })}</button>
        </form>}
      </Popover>}
      <button type="button" className="btn ghost small" onClick={() => void archive()}>
        <Archive aria-hidden /> {t("bulk.archiveren")}
      </button>
      <button type="button" className="btn ghost small danger" onClick={remove}>
        <Trash2 aria-hidden /> {t("bulk.verwijderen")}
      </button>
      <button type="button" className="icon-btn bulk-close" aria-label={t("bulk.wissen")} title={t("bulk.wissen")} onClick={onClear}>
        <X aria-hidden />
      </button>
    </div>
  );
}
