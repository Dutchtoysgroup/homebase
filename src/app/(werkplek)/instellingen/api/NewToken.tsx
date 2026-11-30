"use client";

import { useActionState, useState } from "react";
import { Check, Copy, KeyRound } from "lucide-react";
import { createApiTokenAction } from "@/app/actions";

export function NewToken() {
  const [state, action, pending] = useActionState(createApiTokenAction, null);
  const [copied, setCopied] = useState(false);
  return (
    <div className="panel" style={{ padding: 16, display: "grid", gap: 10 }}>
      <form action={action} className="row">
        <input autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other" name="name" placeholder="Waarvoor, bijvoorbeeld Claude Code" maxLength={80} required style={{ flex: 1 }} aria-label="Naam van de sleutel" />
        <button className="btn primary" type="submit" disabled={pending}><KeyRound aria-hidden /> Sleutel maken</button>
      </form>
      {state?.error && <div className="banner error" role="alert">{state.error}</div>}
      {state?.token && (
        <div className="banner admin" role="status" style={{ display: "grid", gap: 8 }}>
          <span>Kopieer je sleutel nu. Je ziet hem hierna niet meer terug.</span>
          <div className="row" style={{ flexWrap: "nowrap" }}>
            <code style={{ flex: 1, overflowWrap: "anywhere", userSelect: "all" }}>{state.token}</code>
            <button
              type="button"
              className="btn small"
              onClick={async () => {
                await navigator.clipboard.writeText(state.token!);
                setCopied(true);
              }}
            >
              {copied ? <Check aria-hidden /> : <Copy aria-hidden />} {copied ? "Gekopieerd" : "Kopiëren"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
