"use client";

import { useState } from "react";
import { Kanban } from "lucide-react";
import { newBoardAction } from "@/app/actions";
import { SubmitButton } from "@/components/SubmitButton";
import type { BoardSpace } from "@/lib/board-list";
import { HUB_DEFS, HUB_TEMPLATES, type HubTemplateId } from "@/lib/hub-templates";
import { t } from "@/lib/teksten";

/**
 * Nieuw bord met een galerij (plan 4.9): een leeg bord, of een sjabloon. Bij een sjabloon kies je alleen het bord, of
 * de hele omgeving: een pagina met de borden, het formulier en de automatiseringen.
 */
export default function NewBoardForm({ creatable, close }: { creatable: BoardSpace[]; close: () => void }) {
  const [template, setTemplate] = useState<HubTemplateId | "">("");
  const [scope, setScope] = useState<"board" | "hub">("board");
  const [title, setTitle] = useState("");
  const [touched, setTouched] = useState(false);
  const def = template ? HUB_DEFS[template] : null;
  const defaultTitle = (tpl: HubTemplateId | "", sc: "board" | "hub") => (tpl ? (sc === "hub" ? HUB_DEFS[tpl].name : HUB_DEFS[tpl].boards[0].title) : "");
  const pick = (tpl: HubTemplateId | "", sc = scope) => {
    setTemplate(tpl);
    setScope(sc);
    if (!touched) setTitle(defaultTitle(tpl, sc));
  };
  return (
    <form action={newBoardAction} className="boards-new card">
      <fieldset className="boards-gallery">
        <legend>{t("galerij.kies")}</legend>
        <label className={"gallery-card" + (template === "" ? " on" : "")}>
          <input type="radio" name="template" value="" checked={template === ""} onChange={() => pick("")} />
          <span className="gallery-icon" aria-hidden><Kanban /></span>
          <b>{t("galerij.leeg")}</b>
          <span className="muted">{t("galerij.leegUitleg")}</span>
        </label>
        {HUB_TEMPLATES.map((id) => (
          <label key={id} className={"gallery-card" + (template === id ? " on" : "")}>
            <input type="radio" name="template" value={id} checked={template === id} onChange={() => pick(id)} />
            <span className="gallery-icon" aria-hidden>{HUB_DEFS[id].icon}</span>
            <b>{HUB_DEFS[id].name}</b>
            <span className="muted">{HUB_DEFS[id].description}</span>
          </label>
        ))}
      </fieldset>
      {def && (
        <fieldset className="boards-scope">
          <legend className="sr-only">{t("galerij.watMaken")}</legend>
          <label>
            <input type="radio" name="scope" value="board" checked={scope === "board"} onChange={() => pick(template, "board")} />
            <span>
              <b>{t("galerij.alleenBord", { bord: def.boards[0].title })}</b>
              <span className="muted small">{t("galerij.alleenBordUitleg", { kolommen: def.boards[0].columns.map((c) => c.name).join(", "), n: def.boards[0].recipes.length })}</span>
            </span>
          </label>
          <label>
            <input type="radio" name="scope" value="hub" checked={scope === "hub"} onChange={() => pick(template, "hub")} />
            <span>
              <b>{t("galerij.hub")}</b>
              <span className="muted small">
                {t("galerij.hubUitleg", {
                  borden: def.boards.map((b) => b.title).join(t("borden.en")),
                  n: def.boards.reduce((n, b) => n + b.recipes.length, 0),
                  formulier: def.boards.some((b) => b.form) ? t("galerij.metFormulier") : "",
                })}
              </span>
            </span>
          </label>
        </fieldset>
      )}
      <label>
        <span>{scope === "hub" && def ? t("galerij.naamPagina") : t("borden.naam")}</span>
        <input
          name="title"
          required={!def}
          maxLength={200}
          value={title}
          onChange={(e) => {
            setTitle(e.target.value);
            setTouched(true);
          }}
          placeholder={def ? defaultTitle(template, scope) : t("borden.voorbeeld")}
        />
      </label>
      <label>
        <span>{t("borden.ruimte")}</span>
        <select name="spaceId" defaultValue={creatable[0]?.id ?? ""}>
          {creatable.map((s) => (
            <option key={s.id} value={s.id!}>{s.name}</option>
          ))}
        </select>
      </label>
      <div className="boards-new-actions">
        <button type="button" className="btn ghost" onClick={close}>{t("borden.annuleren")}</button>
        <SubmitButton className="btn primary">{scope === "hub" && def ? t("galerij.hubMaken") : t("borden.maken")}</SubmitButton>
      </div>
    </form>
  );
}
