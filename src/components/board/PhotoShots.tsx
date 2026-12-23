"use client";

import { useEffect, useState } from "react";
import { cancelShotAction, createShotAction, finishShotAction, listShotsAction } from "@/app/photo-shots";
import { opslaan } from "@/components/opslaan";
import { offerUndo } from "@/components/UndoLayer";
import type { Shot } from "@/lib/photo-shots";
import { t } from "@/lib/teksten";
import { shotCancelStep } from "@/lib/undo-steps";
import type { ToolProps } from "./BoardTools";

export default function PhotoShots({ boardId, reload }: ToolProps) {
  const [shots, setShots] = useState<Shot[]>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    let active = true;
    listShotsAction(boardId).then(list => { if (active) setShots(list); })
      .catch(() => { if (active) setMessage(t("foto.fout")); });
    return () => { active = false; };
  }, [boardId]);

  async function save(shot: Shot, data?: FormData) {
    if (busy) return;
    if (!data) {
      // Besluit 47: geen vraag vooraf, wel Ongedaan maken (dezelfde aanvragen weer samen, onder dezelfde naam).
      const haal = () => listShotsAction(boardId).then(setShots, () => undefined);
      setMessage("");
      return void opslaan({
        apply: () => setShots(cur => cur?.filter(s => s.id !== shot.id)),
        send: () => cancelShotAction(boardId, shot.id),
        commit: () => {
          offerUndo(t("ongedaan2.foto.opgeheven", { titel: shot.title }), shotCancelStep(boardId, shot, { create: createShotAction, after: haal }));
          void haal();
        },
        revert: () => setShots(cur => cur && [...cur.filter(s => s.id !== shot.id), shot]),
      });
    }
    const file = data.get("image");
    const size = file instanceof File ? file.size : 0;
    if (size > 10 * 1024 ** 2 || !!size === !!String(data.get("url") || "").trim()) return setMessage(t("foto.bestand"));
    setBusy(true);
    setMessage("");
    try {
      const { linked, failedUpdates } = await finishShotAction(boardId, shot.id, data);
      setMessage(failedUpdates.length ? t("foto.deels", { aantal: failedUpdates.length }) : t("foto.klaar", { aantal: linked }));
      reload();
      setShots(await listShotsAction(boardId));
    } catch { setMessage(t("foto.fout")); }
    finally { setBusy(false); }
  }
  return <div className="pop-form">
    <p className="pop-note muted">{t("foto.uitleg")}</p>
    {message && <strong role="status">{message}</strong>}
    {!shots && !message && <span>{t("hulpmiddel.bezig")}</span>}
    {shots && !shots.length && <span className="muted">{t("foto.leeg")}</span>}
    {shots?.slice().sort((a, b) => Number(a.linked) - Number(b.linked)).map(shot => <details className="shot-card" key={shot.id}>
      <summary><strong>{shot.title}</strong> · {shot.requests.length} · {t(shot.linked ? "foto.gereed" : "foto.open")}</summary>
      <div className="tool-list">
        {shot.requests.map(row => <div key={row.id}>
          <a target="_blank" rel="noopener noreferrer" href={`/p/${row.id}`}>{row.title}</a>
          {row.url && <> · <a target="_blank" rel="noopener noreferrer" href={row.url}>{t("foto.bron")}</a></>}
          <div><small>{row.details.map(d => d.name + " · " + d.value).join(" / ")}</small></div>
        </div>)}
      </div>
      {shot.editable && !shot.linked && <form className="pop-form" onSubmit={e => { e.preventDefault(); void save(shot, new FormData(e.currentTarget)); }}>
        <p className="pop-note muted">{t("foto.bestand")} {t("foto.delen")}</p>
        <div className="tool-pair">
          <label>{t("foto.bron")}<input type="file" name="image" accept="image/jpeg,image/png,image/webp" /></label>
          <label>{t("foto.link")}<input className="pop-input" type="url" pattern="https://.+" name="url" maxLength={1800} /></label>
        </div>
        <div className="tool-pair">
          <button type="button" className="btn ghost" onClick={() => save(shot)}>{t("foto.ontbind")}</button>
          <button type="submit" className={"btn primary" + (busy ? " is-pending" : "")} aria-busy={busy || undefined}>{t("foto.koppel", { aantal: shot.requests.length })}</button>
        </div>
      </form>}
    </details>)}
  </div>;
}
