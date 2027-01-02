"use client";

import { CalendarSources, useCalendarBoards } from "@/components/database/CalendarSources";
import type { CalendarSource } from "@/lib/calendar-block";
import type { DbSchema, View } from "@/lib/db-model";
import { t } from "@/lib/teksten";

const NONE: CalendarSource[] = [];

/** Werkbalk van een kalenderweergave: de datumkolom van dit bord, en de andere borden die meedoen (issue 69). */
export default function CalendarOptions({ databaseId, schema, view, onChange, date = true }: { /** Ook de datumkolom van dit bord laten kiezen. */ date?: boolean; databaseId: string; schema: DbSchema; view: View; onChange: (patch: Partial<View>) => void }) {
  const sources = view.calendarSources ?? NONE;
  const { loaded } = useCalendarBoards(sources);
  const dates = schema.properties.filter((p) => p.type === "date");
  return (
    <div className="pop-form calblock-settings mb-calendar">
      {date && <label>
        {t("werkbalk.kalenderDatum")}
        <select value={view.dateProperty ?? ""} onChange={(e) => onChange({ dateProperty: e.target.value || null })}>
          {!dates.some((p) => p.id === view.dateProperty) && <option value="">{t("werkbalk.kiesKolom")}</option>}
          {dates.map((p) => <option key={p.id} value={p.id}>{p.name}{p.level === "subitem" ? ` (${t("kalenderblok.subitem")})` : ""}</option>)}
        </select>
      </label>}
      <CalendarSources sources={sources} loaded={loaded} exclude={databaseId} title={t("werkbalk.kalenderBorden")} max={9} onChange={(next) => onChange({ calendarSources: next })} />
      <p className="muted pop-note">{t("werkbalk.kalenderUitleg")}</p>
    </div>
  );
}
