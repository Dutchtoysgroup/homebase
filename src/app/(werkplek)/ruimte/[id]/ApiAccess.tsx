"use client";

import { useState } from "react";
import { setSpaceApiBlockedAction } from "@/app/actions";
import { t } from "@/lib/teksten";

/** R32: de hele ruimte niet beschikbaar maken via de API en MCP. */
export function ApiAccess({ spaceId, blocked: initial }: { spaceId: string; blocked: boolean }) {
  const [blocked, setBlocked] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <label className="setting">
        <input
          type="checkbox"
          checked={blocked}
          disabled={busy}
          onChange={async (e) => {
            const next = e.target.checked;
            setBusy(true);
            setError(null);
            const r = await setSpaceApiBlockedAction(spaceId, next).finally(() => setBusy(false));
            if (r.ok) setBlocked(next);
            else setError(r.error);
          }}
        />
        <span>
          <b>{t("api.afschermen")}</b>
          <span className="muted">{t("api.afschermenUitleg")}</span>
        </span>
      </label>
      {error && <div className="banner error" role="alert">{error}</div>}
    </div>
  );
}
