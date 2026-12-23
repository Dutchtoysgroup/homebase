"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, History, Pencil, Play, Plus, Sparkles, Trash2, X, Zap } from "lucide-react";
import { isTeamsWorkflowUrl } from "@/lib/teams";
import { isWebhookUrl } from "@/lib/webhook-model";
import { CATEGORY_LABELS, RECIPE_CATEGORIES, recipeSignature, recipesFor, type Recipe } from "@/lib/automation-recipes";
import { statusConflicts } from "@/lib/automation-conflicts";
import { t } from "@/lib/teksten";

/** In TriggerEditor heet de trigger zelf al `t`. */
const t_ = t;
import {
  automationLogAction,
  automationTargetBoards,
  deleteAutomationAction,
  addRecipeAction,
  listAutomationsAction,
  runAutomationNowAction,
  saveAutomationAction,
  setAutomationEnabledAction,
} from "@/app/actions";
import {
  ACTION_LABELS,
  BOARD_ACTIONS,
  ITEM_ONLY_TRIGGERS,
  PARENT_ACTIONS,
  PLACEHOLDERS,
  TRIGGER_LABELS,
  describeAutomation,
  isTimed,
  onParent,
  type Action,
  type ActionType,
  type Automation,
  type AutomationInput,
  type Condition,
  type Recipients,
  type Trigger,
  type TriggerType,
} from "@/lib/automation-model";
import { COLOR_LABELS, dependencyProperty, isComputed, schemaForLevel, type DbSchema, type FilterOp, type Property } from "@/lib/db-model";
import type { People } from "@/components/database/cells";
import { DateInput, TimeInput } from "@/components/DateInput";
import { haalWeg } from "@/components/weghalen";

type Listed = Automation & { canChange: boolean };
type Run = { id: string; status: string; message: string; at: string; rowId: string | null; rowTitle: string | null };

const WEEKDAYS = ["maandag", "dinsdag", "woensdag", "donderdag", "vrijdag", "zaterdag", "zondag"];

/**
 * Automatiseringen van een bord: lijst (als zinnen, zoals in Monday), recepten om snel te beginnen, een bouwer en een
 * logboek per automatisering. De server controleert alles opnieuw (src/lib/automations.ts).
 */
export function AutomationsDialog({
  boardId,
  schema,
  people,
  readOnlyColumns,
  onClose,
  onChanged,
}: {
  boardId: string;
  schema: DbSchema;
  people: People;
  readOnlyColumns: Set<string>;
  onClose: () => void;
  onChanged: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [list, setList] = useState<{ automations: Listed[]; hidden: number; canCreate: boolean; me: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id?: string; draft: AutomationInput } | null>(null);
  const [log, setLog] = useState<{ automation: Listed; runs: Run[] | null } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const names = useMemo(() => Object.fromEntries(people.map((p) => [p.id, p.name])), [people]);

  const load = async () => {
    const r = await listAutomationsAction(boardId);
    if (!r.ok) return setError(r.error);
    setList({ automations: r.automations, hidden: r.hidden, canCreate: r.canCreate, me: r.me });
  };

  useEffect(() => {
    ref.current?.showModal();
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boardId]);

  const act = async (fn: () => Promise<{ ok: true } | { ok: false; error: string }>, message?: string) => {
    setError(null);
    const r = await fn();
    if (!r.ok) return setError(r.error);
    if (message) setNotice(message);
    await load();
    onChanged();
  };

  const close = () => ref.current?.close();

  return (
    <dialog ref={ref} className="mb-dialog au-dialog" onClose={onClose} aria-labelledby="au-title">
      <header>
        {editing || log ? (
          <button type="button" className="icon-btn" aria-label="Terug naar de lijst" onClick={() => { setEditing(null); setLog(null); }}>
            <ArrowLeft aria-hidden />
          </button>
        ) : (
          <Zap aria-hidden />
        )}
        <h2 id="au-title">{editing ? (editing.id ? "Automatisering bewerken" : "Nieuwe automatisering") : log ? "Logboek" : "Automatiseringen"}</h2>
        <button type="button" className="icon-btn" aria-label="Sluiten" onClick={close}>
          <X aria-hidden />
        </button>
      </header>
      {error && <p className="db-error" role="alert">{error}</p>}
      {notice && !error && <p className="au-notice" role="status">{notice}</p>}

      {editing ? (
        <Builder
          key={editing.id ?? "nieuw"}
          boardId={boardId}
          schema={schema}
          people={people}
          names={names}
          readOnlyColumns={readOnlyColumns}
          others={list?.automations.filter(rule => rule.id !== editing.id) ?? []}
          initial={editing.draft}
          onCancel={() => setEditing(null)}
          onSave={async (draft) => {
            setError(null);
            const r = await saveAutomationAction(boardId, draft, editing.id);
            if (!r.ok) return setError(r.error);
            setEditing(null);
            setNotice(editing.id ? "Opgeslagen." : "Automatisering staat aan.");
            await load();
            onChanged();
          }}
        />
      ) : log ? (
        <LogView automation={log.automation} runs={log.runs} />
      ) : !list ? (
        !error && <p className="muted">Laden…</p>
      ) : (
        <div className="au-body">
          {list.automations.length === 0 && <p className="muted">Nog geen automatiseringen. Begin met een recept hieronder, of bouw er zelf een.</p>}
          <ul className="au-list">
            {list.automations.map((a) => (
              <li key={a.id} className={"au-item" + (a.enabled ? "" : " off")}>
                <label className="au-switch" title={a.enabled ? "Staat aan" : "Staat uit"}>
                  <input
                    type="checkbox"
                    checked={a.enabled}
                    disabled={!a.canChange}
                    aria-label={a.enabled ? "Uitzetten" : "Aanzetten"}
                    onChange={(e) => void act(() => setAutomationEnabledAction(a.id, e.target.checked))}
                  />
                  <span aria-hidden />
                </label>
                <div className="au-text">
                  {a.name && <strong>{a.name}</strong>}
                  <p>{describeAutomation(a, schema, names)}</p>
                  <p className="muted au-meta">
                    Door {a.createdByName ?? "onbekend"} · {a.runCount} {a.runCount === 1 ? "keer" : "keer"} uitgevoerd
                    {a.lastRunAt ? ` · laatst ${new Date(a.lastRunAt).toLocaleString("nl-NL", { timeZone: "Europe/Amsterdam", dateStyle: "short", timeStyle: "short" })}` : ""}
                  </p>
                  {a.lastError && <p className="au-error">Laatste fout: {a.lastError}</p>}
                </div>
                <div className="au-actions">
                  <button type="button" className="icon-btn" title="Logboek" aria-label="Logboek" onClick={async () => {
                    setLog({ automation: a, runs: null });
                    const r = await automationLogAction(a.id);
                    if (!r.ok) return setError(r.error);
                    setLog({ automation: a, runs: r.runs });
                  }}>
                    <History aria-hidden />
                  </button>
                  {a.canChange && isTimed(a.trigger) && (
                    <button type="button" className="icon-btn" title="Nu uitproberen" aria-label="Nu uitproberen" onClick={() => void act(async () => {
                      const r = await runAutomationNowAction(a.id);
                      if (r.ok) setNotice(r.ran ? `Uitgevoerd voor ${r.ran} ${r.ran === 1 ? "keer" : "keer"}; zie het logboek.` : "Er was niets om uit te voeren (geen items die nu aan de beurt zijn).");
                      return r;
                    })}>
                      <Play aria-hidden />
                    </button>
                  )}
                  {a.canChange && (
                    <button type="button" className="icon-btn" title="Bewerken" aria-label="Bewerken" onClick={() => setEditing({ id: a.id, draft: { name: a.name, enabled: a.enabled, level: a.level, trigger: a.trigger, conditions: a.conditions, actions: a.actions } })}>
                      <Pencil aria-hidden />
                    </button>
                  )}
                  {a.canChange && (
                    <button type="button" className="icon-btn" title="Verwijderen" aria-label="Verwijderen" onClick={() => {
                      const at = list.automations.indexOf(a);
                      setError(null);
                      setNotice(null);
                      void haalWeg({
                        apply: () => setList((l) => l && { ...l, automations: l.automations.filter((x) => x.id !== a.id) }),
                        revert: () => setList((l) => l && { ...l, automations: l.automations.toSpliced(at, 0, a) }),
                        haal: () => deleteAutomationAction(a.id),
                        weg: t("ongedaan2.automatisering.weg"),
                        terug: t("ongedaan2.automatisering.terug"),
                        scope: `db:${boardId}`,
                        after: () => (ref.current?.isConnected ? load() : undefined),
                      }).then((ok) => ok && onChanged());
                    }}>
                      <Trash2 aria-hidden />
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
          {list.hidden > 0 && (
            <p className="muted pop-note">
              Er {list.hidden === 1 ? "is nog 1 automatisering" : `zijn nog ${list.hidden} automatiseringen`} die kolommen of groepen gebruiken die je niet mag zien.
            </p>
          )}
          {list.canCreate && (
            <>
              <button type="button" className="btn primary" onClick={() => setEditing({ draft: blank(schema) })}>
                <Plus aria-hidden /> Zelf een automatisering bouwen
              </button>
              <h3 className="au-h3"><Sparkles aria-hidden /> {t("recepten.titel")}</h3>
              <RecipeList
                recipes={recipesFor(schema, { boardId, me: list.me })}
                active={new Set(list.automations.map(recipeSignature))}
                onAdd={(r) => act(() => addRecipeAction(boardId, r.id), t("recepten.aan"))}
                onEdit={(r) => setEditing({ draft: r.draft })}
              />
              <p className="muted pop-note"><a href="/automatiseringen">{t("recepten.galerijLink")}</a></p>
            </>
          )}
        </div>
      )}
    </dialog>
  );
}

function LogView({ automation, runs }: { automation: Listed; runs: Run[] | null }) {
  return (
    <div className="au-body">
      <p className="muted">{automation.name || "Automatisering"}: de laatste 50 keer.</p>
      {!runs ? (
        <p className="muted">Laden…</p>
      ) : !runs.length ? (
        <p className="muted">Deze automatisering heeft nog niets gedaan.</p>
      ) : (
        <ul className="au-log">
          {runs.map((r) => (
            <li key={r.id} className={`au-run ${r.status}`}>
              <span className="au-dotstatus" aria-label={r.status === "ok" ? "Gelukt" : r.status === "error" ? "Mislukt" : "Overgeslagen"} />
              <div>
                <p>{r.message}</p>
                <p className="muted au-meta">
                  {new Date(r.at).toLocaleString("nl-NL", { timeZone: "Europe/Amsterdam", dateStyle: "medium", timeStyle: "short" })}
                  {r.rowId && <> · <a href={`/p/${r.rowId}`}>{r.rowTitle || "Naamloos"}</a></>}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Startpunten
// ---------------------------------------------------------------------------------------------

const groupOptions = (schema: DbSchema) => schema.properties.find((p) => p.id === schema.board?.groupProperty)?.options ?? [];
const firstOf = (schema: DbSchema, type: Property["type"]) => schema.properties.find((p) => p.type === type && p.id !== schema.board?.groupProperty);

function blank(schema: DbSchema): AutomationInput {
  const status = firstOf(schema, "status");
  return {
    name: "",
    enabled: true,
    trigger: status ? { type: "columnChanged", column: status.id } : { type: "itemCreated" },
    conditions: [],
    actions: [{ type: "notify", to: { users: [], columns: [], creator: true }, message: "{item} is bijgewerkt door {wie}." }],
  };
}

/** Recepten per categorie: met één klik aan, of eerst aanpassen in de bouwer. */
function RecipeList({ recipes, active, onAdd, onEdit }: { recipes: Recipe[]; active: Set<string>; onAdd: (r: Recipe) => void; onEdit: (r: Recipe) => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  return (
    <div className="au-recipe-groups">
      {RECIPE_CATEGORIES.map((c) => {
        const list = recipes.filter((r) => r.category === c);
        if (!list.length) return null;
        return (
          <section key={c}>
            <h4 className="au-recipe-cat">{CATEGORY_LABELS[c]}</h4>
            <div className="au-recipes">
              {list.map((r) => {
                const on = active.has(recipeSignature(r.draft));
                return (
                  <div key={r.id} className={"au-recipe" + (on ? " on" : "")}>
                    <p>{r.title}</p>
                    <div className="au-recipe-actions">
                      {on ? (
                        <span className="au-recipe-state">{t("recepten.staatAan")}</span>
                      ) : r.needsInput ? (
                        <button type="button" className="btn small primary" onClick={() => onEdit(r)}>{t("recepten.invullen")}</button>
                      ) : (
                        <button
                          type="button"
                          className="btn small primary"
                          disabled={busy === r.id}
                          onClick={async () => {
                            setBusy(r.id);
                            await onAdd(r);
                            setBusy(null);
                          }}
                        >
                          {t("recepten.aanzetten")}
                        </button>
                      )}
                      {!r.needsInput && <button type="button" className="btn small ghost" onClick={() => onEdit(r)}>{t("recepten.aanpassen")}</button>}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Bouwer
// ---------------------------------------------------------------------------------------------

function Builder({
  boardId,
  schema,
  people,
  names,
  readOnlyColumns,
  initial,
  others,
  onCancel,
  onSave,
}: {
  boardId: string;
  schema: DbSchema;
  people: People;
  names: Record<string, string>;
  readOnlyColumns: Set<string>;
  initial: AutomationInput;
  others: Listed[];
  onCancel: () => void;
  onSave: (a: AutomationInput) => Promise<void>;
}) {
  const [a, setA] = useState<AutomationInput>(initial);
  const conflicts = statusConflicts(schema, a, others);
  const [saving, setSaving] = useState(false);
  const [boards, setBoards] = useState<{ id: string; title: string; spaceName: string }[] | null>(null);
  const gp = schema.board!.groupProperty;
  // R55: op een bord met subitems kies je of de automatisering op items of op subitems draait.
  const hasSub = schema.properties.some((p) => p.type === "relation" && p.subitems);
  const sub = a.level === "subitem";
  const columnsFor = (subLevel: boolean) => schemaForLevel(schema, subLevel).properties.filter((p) => p.id !== gp && !(p.type === "relation" && p.subitems));
  const columns = columnsFor(sub);
  const parentColumns = columnsFor(false);
  const writableOf = (list: Property[]) => list.filter((p) => !isComputed(p.type) && !readOnlyColumns.has(p.id));
  const writable = writableOf(columns);
  const groups = groupOptions(schema);
  const boardLevel = (a.trigger.type === "recurring" && !a.trigger.perItem) || a.trigger.type === "itemDeleted";

  useEffect(() => {
    if (!boards && a.actions.some((x) => x.type === "createItem")) automationTargetBoards().then(setBoards, () => setBoards([]));
  }, [a.actions, boards]);

  const setTrigger = (t: Trigger) => setA((cur) => ({ ...cur, trigger: t }));
  // Een subitem zit niet zelf in een groep: verplaatsen en archiveren gaan bij subitems over het hoofditem.
  const groupOnly = (x: Action) => x.type === "moveToGroup" || x.type === "archive";
  const setAction = (i: number, x: Action) =>
    setA((cur) => ({ ...cur, actions: cur.actions.map((y, j) => (j === i ? (cur.level === "subitem" && groupOnly(x) && !onParent(x) ? ({ ...x, on: "parent" } as Action) : x) : y)) }));
  const setCondition = (i: number, c: Condition) => setA((cur) => ({ ...cur, conditions: cur.conditions.map((y, j) => (j === i ? c : y)) }));

  return (
    <form
      className="au-body au-builder"
      onSubmit={async (e) => {
        e.preventDefault();
        setSaving(true);
        await onSave(a);
        setSaving(false);
      }}
    >
      <label className="au-field">
        Naam (optioneel)
        <input autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other" value={a.name} maxLength={120} placeholder="Bijvoorbeeld: Klaar opruimen" onChange={(e) => setA({ ...a, name: e.target.value })} />
      </label>

      {hasSub && (
        <label className="au-field">
          Draait op
          <select
            value={sub ? "subitem" : "item"}
            onChange={(e) => {
              const level = e.target.value === "subitem" ? ("subitem" as const) : undefined;
              const base = blank({ ...schema, properties: [...schemaForLevel(schema, level === "subitem").properties] });
              setA({ ...base, name: a.name, enabled: a.enabled, level });
            }}
          >
            <option value="item">items</option>
            <option value="subitem">subitems (met voorwaarden en acties op het hoofditem)</option>
          </select>
        </label>
      )}

      <section className="au-step">
        <h3><span className="au-badge when">Als</span> trigger</h3>
        <TriggerEditor trigger={a.trigger} schema={schema} columns={columns} groups={groups} people={people} sub={sub} hasSub={hasSub} hasDeps={Boolean(dependencyProperty(schema, boardId))} onChange={setTrigger} />
      </section>

      <section className="au-step">
        <h3><span className="au-badge if">En alleen als</span> voorwaarden {boardLevel && <span className="muted">(alleen per item)</span>}</h3>
        {a.conditions.map((c, i) => (
          <ConditionEditor key={i} condition={c} schema={schema} columns={onParent(c) ? parentColumns : columns} sub={sub} parentColumns={parentColumns} ownColumns={columns} people={people} onChange={(x) => setCondition(i, x)} onRemove={() => setA({ ...a, conditions: a.conditions.filter((_, j) => j !== i) })} />
        ))}
        {!boardLevel && a.conditions.length < 10 && (
          <button
            type="button"
            className="btn ghost small"
            onClick={() => {
              const status = columns.find((c) => c.type === "status");
              const next: Condition = sub ? (status ? { property: status.id, op: "notDone" } : { property: "title", op: "isNotEmpty" }) : { property: gp, op: "is", value: groups[0]?.id };
              setA({ ...a, conditions: [...a.conditions, next] });
            }}
          >
            <Plus aria-hidden /> Voorwaarde
          </button>
        )}
      </section>

      <section className="au-step">
        <h3><span className="au-badge then">Dan</span> acties</h3>
        {a.actions.map((x, i) => (
          <div key={i} className="au-action">
            {sub && PARENT_ACTIONS.has(x.type) && (
              <select
                aria-label="Op welk item"
                className="au-on"
                value={onParent(x) ? "parent" : "self"}
                onChange={(e) => {
                  const parent = e.target.value === "parent";
                  const list = writableOf(parent ? parentColumns : columns);
                  const next = { ...x, on: parent ? ("parent" as const) : undefined } as Action;
                  // Een kolom van het andere niveau past niet: kies de eerste die wel past.
                  if ("column" in next && !list.some((c) => c.id === next.column)) Object.assign(next, { column: (list.find((c) => c.type === "date" && (next.type === "setDate")) ?? list.find((c) => c.type === "status") ?? list[0])?.id ?? "", ...(next.type === "setValue" ? { value: null } : {}) });
                  setAction(i, next);
                }}
              >
                {!groupOnly(x) && <option value="self">bij het subitem</option>}
                <option value="parent">bij het hoofditem</option>
              </select>
            )}
            <ActionEditor
              action={x}
              columns={onParent(x) ? writableOf(parentColumns) : writable}
              allColumns={columns}
              parentPersons={sub ? parentColumns.filter((c) => c.type === "person" && c.level === "item") : []}
              groups={groups}
              people={people}
              boards={boards}
              boardId={boardId}
              boardLevel={boardLevel}
              onChange={(y) => setAction(i, y)}
            />
            {a.actions.length > 1 && (
              <button type="button" className="icon-btn" aria-label="Actie verwijderen" onClick={() => setA({ ...a, actions: a.actions.filter((_, j) => j !== i) })}>
                <Trash2 aria-hidden />
              </button>
            )}
          </div>
        ))}
        {a.actions.length < 10 && (
          <button type="button" className="btn ghost small" onClick={() => setA({ ...a, actions: [...a.actions, { type: "notify", to: { users: [], columns: [], creator: true }, message: "{item} is bijgewerkt." }] })}>
            <Plus aria-hidden /> Nog een actie
          </button>
        )}
        <p className="muted pop-note">In teksten kun je gebruiken: {PLACEHOLDERS.join(" ")} (bijvoorbeeld {"{kolom:Status}"}).</p>
      </section>

      <p className="au-preview">{describeAutomation(a, schema, names)}</p>
      {conflicts.length > 0 && <aside role="status" className="au-conflict">
        <strong>{t("botsing.titel")}</strong>
        {conflicts.map(({ column, first, second }, i) => <div key={i}>
          {[first, second].map((step, index) => <p key={index}><b>{step.name}</b><br />
            {t("botsing.stap", { nummer: step.step, kolom: column, van: step.from, naar: step.to })}</p>)}
        </div>)}
        <small>{t("botsing.uitleg")}</small>
      </aside>}
      <p className="muted pop-note">De automatisering draait met jouw rechten. Wat jij op dit bord niet mag, doet hij ook niet.</p>
      <div className="row mb-dialog-actions">
        <button type="button" className="btn ghost" onClick={onCancel}>Annuleren</button>
        <button type="submit" className="btn primary" disabled={saving}>{saving ? "Opslaan…" : "Opslaan"}</button>
      </div>
    </form>
  );
}

// --- Trigger ---------------------------------------------------------------------------------

function TriggerEditor({ trigger: t, schema, columns, groups, people, sub, hasSub, hasDeps, onChange }: { trigger: Trigger; schema: DbSchema; columns: Property[]; groups: { id: string; name: string }[]; people: People; sub: boolean; hasSub: boolean; hasDeps: boolean; onChange: (t: Trigger) => void }) {
  const dates = columns.filter((c) => c.type === "date");
  const persons = columns.filter((c) => c.type === "person");
  const changeType = (type: TriggerType) => {
    const first = columns[0]?.id ?? "";
    const next: Record<TriggerType, Trigger> = {
      itemCreated: { type: "itemCreated" },
      columnChanged: { type: "columnChanged", column: (columns.find((c) => c.type === "status") ?? columns[0])?.id ?? first },
      groupChanged: { type: "groupChanged", to: groups[0]?.id ?? null },
      personAssigned: { type: "personAssigned", column: persons[0]?.id ?? first },
      nameChanged: { type: "nameChanged" },
      itemDeleted: { type: "itemDeleted" },
      dateArrives: { type: "dateArrives", column: dates[0]?.id ?? first, offsetDays: 0, time: "09:00" },
      recurring: { type: "recurring", every: "week", weekday: 1, time: "09:00" },
      button: { type: "button", label: "Uitvoeren" },
      updateAdded: { type: "updateAdded" },
      formSubmitted: { type: "formSubmitted" },
      subitemsDone: { type: "subitemsDone" },
      dependencyDone: { type: "dependencyDone" },
    };
    onChange(next[type]);
  };
  return (
    <div className="au-fields">
      <select aria-label="Trigger" value={t.type} onChange={(e) => changeType(e.target.value as TriggerType)}>
        {(Object.keys(TRIGGER_LABELS) as TriggerType[])
          .filter((k) => (k !== "dateArrives" || dates.length) && (k !== "personAssigned" || persons.length))
          .filter((k) => !(sub && ITEM_ONLY_TRIGGERS.has(k)) && (k !== "subitemsDone" || hasSub) && (k !== "dependencyDone" || hasDeps))
          .map((k) => <option key={k} value={k}>{TRIGGER_LABELS[k]}</option>)}
      </select>
      {t.type === "columnChanged" && (
        <>
          <ColumnSelect columns={columns.filter((c) => !isComputed(c.type))} value={t.column} onChange={(column) => onChange({ type: "columnChanged", column })} />
          <ChangeValue label="van" column={schema.properties.find((p) => p.id === t.column)} value={t.from ?? null} onChange={(from) => onChange({ ...t, from })} />
          <ChangeValue label="naar" column={schema.properties.find((p) => p.id === t.column)} value={t.to ?? null} onChange={(to) => onChange({ ...t, to })} />
        </>
      )}
      {t.type === "groupChanged" && (
        <select aria-label="Naar groep" value={t.to ?? ""} onChange={(e) => onChange({ ...t, to: e.target.value || null })}>
          <option value="">naar een willekeurige groep</option>
          {groups.map((g) => <option key={g.id} value={g.id}>naar {g.name}</option>)}
        </select>
      )}
      {t.type === "personAssigned" && (
        <>
          <ColumnSelect columns={persons} value={t.column} onChange={(column) => onChange({ ...t, column })} />
          <select aria-label="Wie" value={t.person ?? ""} onChange={(e) => onChange({ ...t, person: e.target.value || null })}>
            <option value="">iedereen</option>
            {people.map((p) => <option key={p.id} value={p.id}>alleen {p.name}</option>)}
          </select>
        </>
      )}
      {t.type === "dateArrives" && (
        <>
          <ColumnSelect columns={dates} value={t.column} onChange={(column) => onChange({ ...t, column })} />
          <select aria-label="Wanneer" value={t.offsetDays === 0 ? "0" : t.offsetDays < 0 ? "voor" : "na"} onChange={(e) => onChange({ ...t, offsetDays: e.target.value === "0" ? 0 : e.target.value === "voor" ? -Math.max(1, Math.abs(t.offsetDays)) : Math.max(1, Math.abs(t.offsetDays)) })}>
            <option value="0">op de dag zelf</option>
            <option value="voor">dagen ervoor</option>
            <option value="na">dagen erna</option>
          </select>
          {t.offsetDays !== 0 && (
            <input type="number" aria-label="Aantal dagen" min={1} max={365} value={Math.abs(t.offsetDays)} onChange={(e) => onChange({ ...t, offsetDays: Math.sign(t.offsetDays) * Math.max(1, Math.min(365, Number(e.target.value) || 1)) })} className="au-num" />
          )}
          <TimeInput aria-label="Tijd" required value={t.time} onChange={(time) => time && onChange({ ...t, time })} />
        </>
      )}
      {t.type === "recurring" && (
        <>
          <select aria-label="Hoe vaak" value={t.every} onChange={(e) => onChange({ ...t, every: e.target.value as typeof t.every })}>
            <option value="day">elke dag</option>
            <option value="weekday">elke werkdag</option>
            <option value="week">elke week</option>
            <option value="month">elke maand</option>
          </select>
          {t.every === "week" && (
            <select aria-label="Dag" value={t.weekday ?? 1} onChange={(e) => onChange({ ...t, weekday: Number(e.target.value) })}>
              {WEEKDAYS.map((d, i) => <option key={d} value={i + 1}>op {d}</option>)}
            </select>
          )}
          {t.every === "month" && (
            <select aria-label="Dag van de maand" value={t.monthDay ?? 1} onChange={(e) => onChange({ ...t, monthDay: Number(e.target.value) })}>
              {Array.from({ length: 30 }, (_, i) => <option key={i} value={i + 1}>op de {i + 1}e</option>)}
              <option value={31}>op de laatste dag</option>
            </select>
          )}
          <TimeInput aria-label="Tijd" required value={t.time} onChange={(time) => time && onChange({ ...t, time })} />
          <label className="row-check">
            <input type="checkbox" checked={Boolean(t.perItem)} onChange={(e) => onChange({ ...t, perItem: e.target.checked })} />
            voor elk item (met de voorwaarden)
          </label>
        </>
      )}
      {t.type === "updateAdded" && <span className="muted">{t_("autoTrigger.updateUitleg")}</span>}
      {t.type === "formSubmitted" && <span className="muted">{t_("autoTrigger.formulierUitleg")}</span>}
      {t.type === "subitemsDone" && <span className="muted">{t_("autoTrigger.subitemsUitleg")}</span>}
      {t.type === "dependencyDone" && <span className="muted">{t_("autoTrigger.wachtUitleg")}</span>}
      {t.type === "button" && (
        <input autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other" aria-label="Tekst op de knop" value={t.label} maxLength={60} placeholder="Tekst op de knop" onChange={(e) => onChange({ ...t, label: e.target.value })} />
      )}
    </div>
  );
}

/** "van" of "naar" bij een kolomwijziging: alleen bij kolommen met vaste waarden. */
function ChangeValue({ label, column, value, onChange }: { label: string; column?: Property; value: string | null; onChange: (v: string | null) => void }) {
  if (!column) return null;
  const opts =
    column.type === "status" || column.type === "select"
      ? (column.options ?? []).map((o) => ({ id: o.id, name: o.name }))
      : column.type === "checkbox"
        ? [{ id: "true", name: "aangevinkt" }]
        : null;
  if (!opts) return null;
  return (
    <select aria-label={label} value={value ?? "*"} onChange={(e) => onChange(e.target.value === "*" ? null : e.target.value)}>
      <option value="*">{label} iets</option>
      <option value="">{label} leeg</option>
      {opts.map((o) => <option key={o.id} value={o.id}>{label} {o.name}</option>)}
    </select>
  );
}

function ColumnSelect({ columns, value, onChange, label = "Kolom" }: { columns: Property[]; value: string; onChange: (id: string) => void; label?: string }) {
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      {!columns.some((c) => c.id === value) && <option value={value}>Kies een kolom</option>}
      {columns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
    </select>
  );
}

// --- Voorwaarden -----------------------------------------------------------------------------

const OPS: Record<string, { op: FilterOp; label: string }[]> = {
  options: [{ op: "is", label: "is" }, { op: "isNot", label: "is niet" }, { op: "isAnyOf", label: t("autoVoorwaarde.isEenVan") }, { op: "isNoneOf", label: t("autoVoorwaarde.isGeenVan") }, { op: "isEmpty", label: "is leeg" }, { op: "isNotEmpty", label: "is niet leeg" }],
  status: [{ op: "is", label: "is" }, { op: "isNot", label: "is niet" }, { op: "isAnyOf", label: t("autoVoorwaarde.isEenVan") }, { op: "isNoneOf", label: t("autoVoorwaarde.isGeenVan") }, { op: "notDone", label: "is nog open" }, { op: "done", label: "is klaar" }],
  person: [{ op: "contains", label: "bevat" }, { op: "notContains", label: "bevat niet" }, { op: "isEmpty", label: "is leeg" }, { op: "isNotEmpty", label: "is niet leeg" }],
  date: [{ op: "today", label: "is vandaag" }, { op: "overdue", label: "is verlopen" }, { op: "next7", label: "valt in de komende 7 dagen" }, { op: "thisWeek", label: "valt deze week" }, { op: "isEmpty", label: "is leeg" }, { op: "isNotEmpty", label: "is niet leeg" }],
  number: [{ op: "eq", label: "is gelijk aan" }, { op: "gt", label: "is groter dan" }, { op: "lt", label: "is kleiner dan" }, { op: "isEmpty", label: "is leeg" }],
  checkbox: [{ op: "checked", label: "is aangevinkt" }, { op: "unchecked", label: "is niet aangevinkt" }],
  text: [{ op: "contains", label: "bevat" }, { op: "notContains", label: "bevat niet" }, { op: "isEmpty", label: "is leeg" }, { op: "isNotEmpty", label: "is niet leeg" }],
};
const opsFor = (p?: Property) =>
  !p ? OPS.text : p.type === "status" ? OPS.status : p.type === "select" ? OPS.options : p.type === "multiSelect" ? OPS.person : p.type === "person" ? OPS.person : OPS[p.type] ?? OPS.text;
const isList = (op: FilterOp) => op === "isAnyOf" || op === "isNoneOf";
const needsValue = (op: FilterOp) => ["is", "isNot", "contains", "notContains", "eq", "gt", "lt"].includes(op);

function ConditionEditor({
  condition: c,
  schema,
  columns,
  sub,
  ownColumns,
  parentColumns,
  people,
  onChange,
  onRemove,
}: {
  condition: Condition;
  schema: DbSchema;
  columns: Property[];
  sub: boolean;
  ownColumns: Property[];
  parentColumns: Property[];
  people: People;
  onChange: (c: Condition) => void;
  onRemove: () => void;
}) {
  const gp = schema.board!.groupProperty;
  const p = schema.properties.find((x) => x.id === c.property);
  const ops = c.property === "title" ? OPS.text : opsFor(p);
  const on = c.on === "parent" ? ({ on: "parent" } as const) : {};
  return (
    <div className="au-fields au-cond">
      {sub && (
        <select
          aria-label="Bij welk item"
          value={c.on === "parent" ? "parent" : "self"}
          onChange={(e) => {
            const parent = e.target.value === "parent";
            const list = parent ? parentColumns : ownColumns;
            const first = list.find((x) => x.type === "status") ?? list[0];
            onChange({ property: first?.id ?? "title", op: (first ? opsFor(first) : OPS.text)[0].op, value: undefined, ...(parent ? { on: "parent" as const } : {}) });
          }}
        >
          <option value="self">bij het subitem</option>
          <option value="parent">bij het hoofditem</option>
        </select>
      )}
      <select aria-label="Kolom" value={c.property} onChange={(e) => {
        const np = schema.properties.find((x) => x.id === e.target.value);
        onChange({ property: e.target.value, op: (e.target.value === "title" ? OPS.text : opsFor(np))[0].op, value: undefined, ...on });
      }}>
        {!(sub && c.on !== "parent") && <option value={gp}>Groep</option>}
        <option value="title">Naam</option>
        {columns.filter((x) => !["formula", "rollup", "relation"].includes(x.type)).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
      </select>
      <select aria-label="Vergelijking" value={c.op} onChange={(e) => {
        const op = e.target.value as FilterOp;
        // Van één waarde naar een lijst (en terug): neem de gekozen waarde mee.
        const value = isList(op) ? (Array.isArray(c.value) ? c.value : typeof c.value === "string" && c.value ? [c.value] : []) : Array.isArray(c.value) ? c.value[0] : c.value;
        onChange({ ...c, op, value });
      }}>
        {ops.map((o) => <option key={o.op} value={o.op}>{o.label}</option>)}
      </select>
      {isList(c.op) && p && <OptionsPicker options={p.options ?? []} value={Array.isArray(c.value) ? (c.value as string[]) : []} onChange={(value) => onChange({ ...c, value })} />}
      {needsValue(c.op) && <ConditionValue property={c.property === "title" ? undefined : p} people={people} value={c.value} onChange={(value) => onChange({ ...c, value })} />}
      <button type="button" className="icon-btn" aria-label="Voorwaarde verwijderen" onClick={onRemove}><Trash2 aria-hidden /></button>
    </div>
  );
}

function OptionsPicker({ options, value, onChange }: { options: { id: string; name: string }[]; value: string[]; onChange: (v: string[]) => void }) {
  const names = options.filter((o) => value.includes(o.id)).map((o) => o.name);
  return (
    <details className="au-people">
      <summary>{names.length ? names.join(", ") : t("autoVoorwaarde.kiesOpties")}</summary>
      <div>
        {options.map((o) => (
          <label key={o.id} className="row-check">
            <input type="checkbox" checked={value.includes(o.id)} onChange={() => onChange(value.includes(o.id) ? value.filter((x) => x !== o.id) : [...value, o.id])} /> {o.name}
          </label>
        ))}
      </div>
    </details>
  );
}

function ConditionValue({ property: p, people, value, onChange }: { property?: Property; people: People; value: unknown; onChange: (v: unknown) => void }) {
  if (p && (p.type === "status" || p.type === "select" || p.type === "multiSelect")) {
    return (
      <select aria-label="Waarde" value={String(value ?? "")} onChange={(e) => onChange(e.target.value)}>
        <option value="">Kies…</option>
        {(p.options ?? []).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
      </select>
    );
  }
  if (p?.type === "person") {
    return (
      <select aria-label="Persoon" value={String(value ?? "")} onChange={(e) => onChange(e.target.value)}>
        <option value="">Kies…</option>
        {people.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
      </select>
    );
  }
  if (p?.type === "number") return <input type="number" aria-label="Waarde" className="au-num" value={value === undefined ? "" : String(value)} onChange={(e) => onChange(e.target.value === "" ? undefined : Number(e.target.value))} />;
  return <input autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other" aria-label="Waarde" value={String(value ?? "")} onChange={(e) => onChange(e.target.value)} />;
}

// --- Acties ----------------------------------------------------------------------------------

function ActionEditor({
  action: x,
  columns,
  allColumns,
  parentPersons,
  groups,
  people,
  boards,
  boardId,
  boardLevel,
  onChange,
}: {
  action: Action;
  columns: Property[];
  allColumns: Property[];
  /** Bij een automatisering op subitems: persoonskolommen van het hoofditem. */
  parentPersons: Property[];
  groups: { id: string; name: string }[];
  people: People;
  boards: { id: string; title: string; spaceName: string }[] | null;
  boardId: string;
  boardLevel: boolean;
  onChange: (a: Action) => void;
}) {
  const of = (type: Property["type"]) => columns.filter((c) => c.type === type);
  const persons = allColumns.filter((c) => c.type === "person");
  const changeType = (type: ActionType) => {
    const first = columns[0]?.id ?? "";
    const next: Record<ActionType, Action> = {
      setValue: { type: "setValue", column: (columns.find((c) => c.type === "status") ?? columns[0])?.id ?? first, value: null },
      clear: { type: "clear", column: first },
      setDate: { type: "setDate", column: of("date")[0]?.id ?? first, days: 0 },
      shiftDate: { type: "shiftDate", column: of("date")[0]?.id ?? first, days: 7 },
      increment: { type: "increment", column: of("number")[0]?.id ?? first, by: 1 },
      moveToGroup: { type: "moveToGroup", group: groups[0]?.id ?? "" },
      archive: { type: "archive" },
      assign: { type: "assign", column: of("person")[0]?.id ?? first, who: "creator", mode: "add" },
      notify: { type: "notify", to: { users: [], columns: persons[0] ? [persons[0].id] : [], creator: !persons[0] }, message: "{item} is bijgewerkt door {wie}." },
      email: { type: "email", to: { users: [], columns: persons[0] ? [persons[0].id] : [], creator: !persons[0] }, subject: "{item}", message: "{wie} heeft {item} op het bord {bord} bijgewerkt." },
      createItem: { type: "createItem", boardId: null, group: groups[0]?.id ?? null, name: "{item}" },
      duplicate: { type: "duplicate", group: null },
      delete: { type: "delete" },
      addUpdate: { type: "addUpdate", text: "{wie} heeft dit item bijgewerkt." },
      rename: { type: "rename", name: "{item}" },
      teams: { type: "teams", url: "", channel: "", message: "{item} op het bord {bord} is bijgewerkt door {wie}." },
      complete: { type: "complete" },
      todo: { type: "todo", to: { users: [], columns: persons[0] && !boardLevel ? [persons[0].id] : [], actor: !persons[0] || boardLevel }, title: "{item}", dateColumn: boardLevel ? null : (of("date")[0]?.id ?? null), days: null },
      meeting: { type: "meeting", to: { users: [], columns: persons[0] ? [persons[0].id] : [], creator: !persons[0] }, dateColumn: of("date")[0]?.id ?? first, title: "{item}", minutes: 30, message: "Afspraak voor {item} op het bord {bord}." },
      webhook: { type: "webhook", url: "", secret: "", message: "{item} is bijgewerkt door {wie}." },
    };
    onChange(next[type]);
  };
  const available = (Object.keys(ACTION_LABELS) as ActionType[]).filter((t) => {
    if (boardLevel && !BOARD_ACTIONS.has(t)) return false;
    if (t === "meeting" && !of("date").length) return false;
    if ((t === "setDate" || t === "shiftDate") && !of("date").length) return false;
    if (t === "increment" && !of("number").length) return false;
    if (t === "assign" && !of("person").length) return false;
    return true;
  });
  return (
    <div className="au-fields">
      <select aria-label="Actie" value={x.type} onChange={(e) => changeType(e.target.value as ActionType)}>
        {available.map((t) => <option key={t} value={t}>{ACTION_LABELS[t]}</option>)}
        {!available.includes(x.type) && <option value={x.type}>{ACTION_LABELS[x.type]} (niet beschikbaar)</option>}
      </select>
      {x.type === "setValue" && (
        <>
          <ColumnSelect columns={columns} value={x.column} onChange={(column) => onChange({ type: "setValue", column, value: null })} />
          <ValueInput column={columns.find((c) => c.id === x.column)} people={people} value={x.value} onChange={(value) => onChange({ ...x, value })} />
        </>
      )}
      {x.type === "clear" && <ColumnSelect columns={columns} value={x.column} onChange={(column) => onChange({ ...x, column })} />}
      {(x.type === "setDate" || x.type === "shiftDate") && (
        <>
          <ColumnSelect columns={of("date")} value={x.column} onChange={(column) => onChange({ ...x, column })} />
          <span className="muted">{x.type === "setDate" ? "op vandaag +" : "met"}</span>
          <input type="number" className="au-num" aria-label="Dagen" value={x.days} onChange={(e) => onChange({ ...x, days: Math.trunc(Number(e.target.value) || 0) })} />
          <span className="muted">dagen</span>
        </>
      )}
      {x.type === "increment" && (
        <>
          <ColumnSelect columns={of("number")} value={x.column} onChange={(column) => onChange({ ...x, column })} />
          <span className="muted">met</span>
          <input type="number" className="au-num" aria-label="Optellen" value={x.by} onChange={(e) => onChange({ ...x, by: Number(e.target.value) || 0 })} />
        </>
      )}
      {x.type === "moveToGroup" && (
        <select aria-label="Groep" value={x.group} onChange={(e) => onChange({ ...x, group: e.target.value })}>
          {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
        </select>
      )}
      {x.type === "assign" && (
        <>
          <select aria-label="Wie" value={x.who} onChange={(e) => onChange({ ...x, who: e.target.value as typeof x.who })}>
            <option value="creator">de maker van het item</option>
            <option value="actor">wie de wijziging deed</option>
            <option value="users">deze collega's</option>
          </select>
          {x.who === "users" && <PeoplePicker people={people} value={x.users ?? []} onChange={(users) => onChange({ ...x, users })} />}
          <span className="muted">bij</span>
          <ColumnSelect columns={of("person")} value={x.column} onChange={(column) => onChange({ ...x, column })} />
          <select aria-label="Toevoegen of vervangen" value={x.mode} onChange={(e) => onChange({ ...x, mode: e.target.value as typeof x.mode })}>
            <option value="add">erbij</option>
            <option value="replace">in plaats van wie er staat</option>
          </select>
        </>
      )}
      {(x.type === "notify" || x.type === "email") && (
        <div className="au-wide">
          <RecipientsPicker to={x.to} persons={persons} parentPersons={parentPersons} people={people} boardLevel={boardLevel} onChange={(to) => onChange({ ...x, to })} />
          {x.type === "email" && (
            <input autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other" aria-label="Onderwerp" placeholder="Onderwerp" value={x.subject} maxLength={150} onChange={(e) => onChange({ ...x, subject: e.target.value })} />
          )}
          <textarea aria-label="Bericht" rows={x.type === "email" ? 4 : 2} maxLength={x.type === "email" ? 5000 : 500} value={x.message} onChange={(e) => onChange({ ...x, message: e.target.value })} />
        </div>
      )}
      {x.type === "teams" && (
        <div className="au-wide">
          <input
            type="url"
            autoComplete="off"
            data-1p-ignore
            data-lpignore="true"
            aria-label={t("teams.link")}
            placeholder={t("teams.linkVoorbeeld")}
            value={x.url}
            maxLength={2000}
            onChange={(e) => onChange({ ...x, url: e.target.value.trim() })}
          />
          {x.url && !isTeamsWorkflowUrl(x.url) && <p className="au-error">{t("teams.linkFout")}</p>}
          <input autoComplete="off" aria-label={t("teams.kanaal")} placeholder={t("teams.kanaal")} value={x.channel ?? ""} maxLength={80} onChange={(e) => onChange({ ...x, channel: e.target.value })} />
          <textarea aria-label="Bericht" rows={2} maxLength={1000} value={x.message} onChange={(e) => onChange({ ...x, message: e.target.value })} />
          <p className="muted pop-note">{t("teams.uitleg")}</p>
        </div>
      )}
      {x.type === "complete" && <span className="muted">{t("autoActie.klaarUitleg")}</span>}
      {x.type === "todo" && (
        <div className="au-wide">
          <RecipientsPicker to={x.to} persons={persons} parentPersons={parentPersons} people={people} boardLevel={boardLevel} onChange={(to) => onChange({ ...x, to })} />
          <input autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other" aria-label={t("autoActie.todoTitel")} placeholder={t("autoActie.todoTitel")} value={x.title} maxLength={300} onChange={(e) => onChange({ ...x, title: e.target.value })} />
          <div className="au-fields">
            <select
              aria-label={t("autoActie.todoGeenDatum")}
              value={x.dateColumn ? `col:${x.dateColumn}` : typeof x.days === "number" ? "days" : ""}
              onChange={(e) => {
                const v = e.target.value;
                onChange({ ...x, dateColumn: v.startsWith("col:") ? v.slice(4) : null, days: v === "days" ? (x.days ?? 0) : null });
              }}
            >
              <option value="">{t("autoActie.todoGeenDatum")}</option>
              {!boardLevel && of("date").map((c) => <option key={c.id} value={`col:${c.id}`}>{t("autoActie.todoKolom", { kolom: c.name })}</option>)}
              <option value="days">{t("autoActie.todoDagen")} …</option>
            </select>
            {!x.dateColumn && typeof x.days === "number" && (
              <>
                <input type="number" className="au-num" aria-label={t("autoActie.dagen")} value={x.days} onChange={(e) => onChange({ ...x, days: Math.trunc(Number(e.target.value) || 0) })} />
                <span className="muted">{t("autoActie.dagen")}</span>
              </>
            )}
          </div>
          <p className="muted pop-note">{t("autoActie.todoUitleg")}</p>
        </div>
      )}
      {x.type === "meeting" && (
        <div className="au-wide">
          <RecipientsPicker to={x.to} persons={persons} parentPersons={parentPersons} people={people} boardLevel={boardLevel} onChange={(to) => onChange({ ...x, to })} />
          <div className="au-fields">
            <span className="muted">{t("autoActie.afspraakOp")}</span>
            <ColumnSelect columns={of("date")} value={x.dateColumn} onChange={(dateColumn) => onChange({ ...x, dateColumn })} />
            <input type="number" className="au-num" min={5} max={600} aria-label={t("autoActie.afspraakMinuten")} value={x.minutes} onChange={(e) => onChange({ ...x, minutes: Math.min(600, Math.max(5, Math.trunc(Number(e.target.value) || 30))) })} />
            <span className="muted">{t("autoActie.afspraakMinuten")}</span>
          </div>
          <input autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other" aria-label={t("autoActie.afspraakTitel")} placeholder={t("autoActie.afspraakTitel")} value={x.title} maxLength={150} onChange={(e) => onChange({ ...x, title: e.target.value })} />
          <textarea aria-label="Bericht" rows={2} maxLength={2000} value={x.message} onChange={(e) => onChange({ ...x, message: e.target.value })} />
          <p className="muted pop-note">{t("autoActie.afspraakUitleg")}</p>
        </div>
      )}
      {x.type === "webhook" && (
        <div className="au-wide">
          <input type="url" autoComplete="off" data-1p-ignore data-lpignore="true" aria-label={t("autoActie.webhookAdres")} placeholder={t("autoActie.webhookAdres")} value={x.url} maxLength={2000} onChange={(e) => onChange({ ...x, url: e.target.value.trim() })} />
          {x.url && !isWebhookUrl(x.url) && <p className="au-error">{t("autoActie.webhookFout")}</p>}
          <input type="password" autoComplete="new-password" data-1p-ignore data-lpignore="true" aria-label={t("autoActie.webhookSleutel")} placeholder={t("autoActie.webhookSleutel")} value={x.secret ?? ""} maxLength={200} onChange={(e) => onChange({ ...x, secret: e.target.value })} />
          <textarea aria-label="Bericht" rows={2} maxLength={1000} value={x.message ?? ""} onChange={(e) => onChange({ ...x, message: e.target.value })} />
          <p className="muted pop-note">{t("autoActie.webhookUitleg")}</p>
        </div>
      )}
      {x.type === "createItem" && (
        <div className="au-wide">
          <div className="au-fields">
            <select aria-label="Op welk bord" value={x.boardId ?? ""} onChange={(e) => onChange({ ...x, boardId: e.target.value || null, group: e.target.value ? null : groups[0]?.id ?? null })}>
              <option value="">op dit bord</option>
              {(boards ?? []).filter((b) => b.id !== boardId).map((b) => <option key={b.id} value={b.id}>op {b.title} · {b.spaceName}</option>)}
            </select>
            {!x.boardId && (
              <select aria-label="In groep" value={x.group ?? ""} onChange={(e) => onChange({ ...x, group: e.target.value || null })}>
                {groups.map((g) => <option key={g.id} value={g.id}>in {g.name}</option>)}
              </select>
            )}
            <label className="row-check"><input type="checkbox" checked={Boolean(x.copyValues)} onChange={(e) => onChange({ ...x, copyValues: e.target.checked })} /> waarden overnemen</label>
          </div>
          <input autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other" aria-label="Naam van het nieuwe item" value={x.name} maxLength={300} onChange={(e) => onChange({ ...x, name: e.target.value })} />
        </div>
      )}
      {x.type === "duplicate" && (
        <select aria-label="Naar groep" value={x.group ?? ""} onChange={(e) => onChange({ ...x, group: e.target.value || null })}>
          <option value="">in dezelfde groep</option>
          {groups.map((g) => <option key={g.id} value={g.id}>naar {g.name}</option>)}
        </select>
      )}
      {x.type === "addUpdate" && <textarea className="au-wide" aria-label="Tekst van de update" rows={2} maxLength={5000} value={x.text} onChange={(e) => onChange({ ...x, text: e.target.value })} />}
      {x.type === "rename" && <input autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other" aria-label="Nieuwe naam" value={x.name} maxLength={300} onChange={(e) => onChange({ ...x, name: e.target.value })} />}
    </div>
  );
}

function ValueInput({ column: p, people, value, onChange }: { column?: Property; people: People; value: unknown; onChange: (v: unknown) => void }) {
  if (!p) return null;
  if (p.type === "status" || p.type === "select") {
    return (
      <select aria-label="Waarde" value={String(value ?? "")} onChange={(e) => onChange(e.target.value || null)}>
        <option value="">Kies…</option>
        {(p.options ?? []).map((o) => <option key={o.id} value={o.id}>{o.name} ({COLOR_LABELS[o.color].toLowerCase()})</option>)}
      </select>
    );
  }
  if (p.type === "multiSelect") {
    const cur = Array.isArray(value) ? (value as string[]) : [];
    return (
      <span className="au-chips">
        {(p.options ?? []).map((o) => (
          <label key={o.id} className="row-check"><input type="checkbox" checked={cur.includes(o.id)} onChange={() => onChange(cur.includes(o.id) ? cur.filter((x) => x !== o.id) : [...cur, o.id])} /> {o.name}</label>
        ))}
      </span>
    );
  }
  if (p.type === "checkbox") return <select aria-label="Waarde" value={value === true ? "1" : "0"} onChange={(e) => onChange(e.target.value === "1")}><option value="1">aangevinkt</option><option value="0">uitgevinkt</option></select>;
  if (p.type === "person") return <PeoplePicker people={people} value={Array.isArray(value) ? (value as string[]) : []} onChange={onChange} />;
  if (p.type === "number") return <input type="number" className="au-num" aria-label="Waarde" value={typeof value === "number" ? value : ""} onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))} />;
  if (p.type === "date") return <DateInput aria-label="Datum" value={((value as { start?: string } | null)?.start ?? "").slice(0, 10)} onChange={(d) => onChange(d ? { start: d } : null)} />;
  return <input autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other" aria-label="Waarde" value={typeof value === "string" ? value : ""} onChange={(e) => onChange(e.target.value)} />;
}

function PeoplePicker({ people, value, onChange }: { people: People; value: string[]; onChange: (v: string[]) => void }) {
  return (
    <details className="au-people">
      <summary>{value.length ? value.map((id) => people.find((p) => p.id === id)?.name ?? "?").join(", ") : "Kies collega's"}</summary>
      <div>
        {people.map((p) => (
          <label key={p.id} className="row-check">
            <input type="checkbox" checked={value.includes(p.id)} onChange={() => onChange(value.includes(p.id) ? value.filter((x) => x !== p.id) : [...value, p.id])} /> {p.name}
          </label>
        ))}
      </div>
    </details>
  );
}

function RecipientsPicker({ to, persons, parentPersons, people, boardLevel, onChange }: { to: Recipients; persons: Property[]; parentPersons: Property[]; people: People; boardLevel: boolean; onChange: (r: Recipients) => void }) {
  const toggle = (id: string) => onChange({ ...to, columns: to.columns.includes(id) ? to.columns.filter((x) => x !== id) : [...to.columns, id] });
  return (
    <div className="au-fields au-recipients">
      <span className="muted">Aan:</span>
      {!boardLevel &&
        persons.map((c) => (
          <label key={c.id} className="row-check">
            <input type="checkbox" checked={to.columns.includes(c.id)} onChange={() => toggle(c.id)} />
            {t("autoActie.iedereenIn", { kolom: c.name })}
          </label>
        ))}
      {!boardLevel &&
        parentPersons.map((c) => (
          <label key={c.id} className="row-check">
            <input type="checkbox" checked={to.columns.includes(c.id)} onChange={() => toggle(c.id)} />
            {t("autoActie.iedereenInHoofditem", { kolom: c.name })}
          </label>
        ))}
      {!boardLevel && (
        <label className="row-check"><input type="checkbox" checked={Boolean(to.creator)} onChange={(e) => onChange({ ...to, creator: e.target.checked })} /> maker van het item</label>
      )}
      <label className="row-check"><input type="checkbox" checked={Boolean(to.actor)} onChange={(e) => onChange({ ...to, actor: e.target.checked })} /> wie het startte (bij een tijd: jij)</label>
      <PeoplePicker people={people} value={to.users} onChange={(users) => onChange({ ...to, users })} />
    </div>
  );
}
