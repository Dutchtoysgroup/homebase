"use client";

import { useEffect, useRef, useState } from "react";
import { ShieldCheck, X } from "lucide-react";
import { getBoardRulesAction, setBoardRuleAction } from "@/app/actions";
import type { BoardRule } from "@/lib/board-model";
import { TodoPlek } from "@/components/NotitiesNaam";

export interface RuleTarget {
  targetType: BoardRule["targetType"];
  targetId: string;
  name: string;
}

type Person = { id: string; name: string; email: string };

/**
 * Wie ziet en wie bewerkt een kolom of groep van een bord. Alleen voor wie volledige toegang tot het bord heeft
 * (de server controleert dat ook). Je kiest uit iedereen die het bord kan openen.
 */
export function RulesDialog({ boardId, target, onClose, onSaved }: { boardId: string; target: RuleTarget; onClose: () => void; onSaved: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [people, setPeople] = useState<Person[] | null>(null);
  const [viewers, setViewers] = useState<string[] | null>(null);
  const [editors, setEditors] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const what = target.targetType === "column" ? "kolom" : "groep";

  useEffect(() => {
    ref.current?.showModal();
    getBoardRulesAction(boardId).then((r) => {
      if (!r.ok) return setError(r.error);
      setPeople(r.people);
      const rule = r.rules.find((x) => x.targetType === target.targetType && x.targetId === target.targetId);
      setViewers(rule?.viewers ?? null);
      setEditors(rule?.editors ?? null);
    }, () => setError("De rechten konden niet geladen worden."));
  }, [boardId, target]);

  const save = async () => {
    setSaving(true);
    const r = await setBoardRuleAction(boardId, { targetType: target.targetType, targetId: target.targetId, viewers, editors });
    setSaving(false);
    if (!r.ok) return setError(r.error);
    onSaved();
    onClose();
  };

  const toggle = (list: string[] | null, id: string) => {
    const cur = list ?? [];
    return cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
  };
  // Wie de kolom niet ziet, kan hem ook niet aanpassen.
  const editable = (p: Person) => viewers === null || viewers.includes(p.id);

  return (
    <dialog ref={ref} className="mb-dialog" onClose={onClose} aria-labelledby="mb-rules-title">
      <header>
        <ShieldCheck aria-hidden />
        <h2 id="mb-rules-title">Rechten voor {what} &quot;{target.name}&quot;</h2>
        <button type="button" className="icon-btn" aria-label="Sluiten" onClick={() => ref.current?.close()}>
          <X aria-hidden />
        </button>
      </header>
      {!people && !error && <p className="muted">Laden…</p>}
      {error && <p className="db-error" role="alert">{error}</p>}
      {people && (
        <div className="mb-dialog-body">
          <fieldset>
            <legend>Wie mag deze {what} zien?</legend>
            <label className="row-check">
              <input type="radio" name="zien" checked={viewers === null} onChange={() => setViewers(null)} />
              Iedereen met toegang tot het bord
            </label>
            <label className="row-check">
              <input type="radio" name="zien" checked={viewers !== null} onChange={() => setViewers(viewers ?? [])} />
              Alleen deze mensen
            </label>
            {viewers !== null && (
              <ul className="mb-people-list">
                {people.map((p) => (
                  <li key={p.id}>
                    <label className="row-check">
                      <input type="checkbox" checked={viewers.includes(p.id)} onChange={() => {
                        const next = toggle(viewers, p.id);
                        setViewers(next);
                        if (editors) setEditors(editors.filter((e) => next.includes(e)));
                      }} />
                      {p.name} <span className="muted">{p.email}</span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </fieldset>
          <fieldset>
            <legend>Wie mag deze {what} aanpassen?</legend>
            <label className="row-check">
              <input type="radio" name="bewerken" checked={editors === null} onChange={() => setEditors(null)} />
              {viewers === null ? "Iedereen die het bord mag bewerken" : "Iedereen hierboven die het bord mag bewerken"}
            </label>
            <label className="row-check">
              <input type="radio" name="bewerken" checked={editors !== null} onChange={() => setEditors(editors ?? [])} />
              Alleen deze mensen
            </label>
            {editors !== null && (
              <ul className="mb-people-list">
                {people.filter(editable).map((p) => (
                  <li key={p.id}>
                    <label className="row-check">
                      <input type="checkbox" checked={editors.includes(p.id)} onChange={() => setEditors(toggle(editors, p.id))} />
                      {p.name}
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </fieldset>
          <p className="muted pop-note">
            Wie volledige toegang tot het bord heeft, ziet en bewerkt altijd alles. Staat iemand er niet tussen? Deel het bord dan eerst met die persoon.
            {target.targetType === "group" ? <> Wie een groep niet ziet, ziet ook de items erin niet, ook niet bij zoeken of in <TodoPlek />.</> : <> Wie een kolom niet ziet, krijgt de waarden ook niet via zoeken, <TodoPlek /> of de API.</>}
          </p>
          <div className="row mb-dialog-actions">
            <button type="button" className="btn ghost" onClick={() => ref.current?.close()}>Annuleren</button>
            <button type="button" className="btn primary" disabled={saving} onClick={() => void save()}>{saving ? "Opslaan…" : "Opslaan"}</button>
          </div>
        </div>
      )}
    </dialog>
  );
}
