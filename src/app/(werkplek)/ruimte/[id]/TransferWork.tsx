"use client";

import { useActionState } from "react";
import { ArrowRightLeft } from "lucide-react";
import { transferTeamWorkAction } from "@/app/actions";

/** Teamlead: het open werk van een lid overdragen aan een ander lid (bijvoorbeeld bij een vertrek). */
export function TransferWork({ spaceId, members }: { spaceId: string; members: { id: string; name: string }[] }) {
  const [state, action, pending] = useActionState(transferTeamWorkAction, null);
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <form action={action} className="row">
        <input type="hidden" name="spaceId" value={spaceId} />
        <select name="from" aria-label="Van wie" required style={{ flex: "1 1 200px", maxWidth: 260 }}>
          {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
        <span className="muted">naar</span>
        <select name="to" aria-label="Naar wie" required defaultValue={members[1]?.id} style={{ flex: "1 1 200px", maxWidth: 260 }}>
          {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
        <button className="btn" type="submit" disabled={pending}><ArrowRightLeft aria-hidden /> Overdragen</button>
      </form>
      {state?.error && <div className="banner error" role="alert">{state.error}</div>}
      {state?.message && <div className="banner admin" role="status">{state.message}</div>}
    </div>
  );
}
