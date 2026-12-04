"use client";

import { useActionState } from "react";
import { setTeamDeadlineMailAction } from "@/app/actions";
import { DEADLINE_MAIL_DAYS, daysBeforeLabel } from "@/lib/digest-model";

/** De standaard voor deadlinemails van het team (R53), in te stellen door een teamlead. */
export function DeadlineMail({ spaceId, on, days }: { spaceId: string; on: boolean; days: number }) {
  const [state, action, pending] = useActionState(setTeamDeadlineMailAction, null);
  return (
    <form action={action} style={{ display: "grid", gap: 10 }}>
      <input type="hidden" name="spaceId" value={spaceId} />
      <label className="setting">
        <input type="checkbox" name="on" defaultChecked={on} />
        <span>
          <b>Eigenaren krijgen een deadlinemail</b>
          <span className="muted">Wie als persoon bij een item of subitem staat. Volgers en andere leden krijgen niets.</span>
        </span>
      </label>
      <div className="row">
        <select name="days" aria-label="Wanneer" defaultValue={String(days)} style={{ flex: "1 1 240px", maxWidth: 320 }}>
          {DEADLINE_MAIL_DAYS.map((d) => <option key={d} value={d}>{daysBeforeLabel(d)}</option>)}
        </select>
        <button className="btn" type="submit" disabled={pending}>Opslaan</button>
      </div>
      {state?.error && <div className="banner error" role="alert">{state.error}</div>}
      {state?.message && <div className="banner admin" role="status">{state.message}</div>}
    </form>
  );
}
