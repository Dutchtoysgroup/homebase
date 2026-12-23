"use client";

import { useEffect, useState } from "react";
import { Bell, ChevronRight, CornerLeftUp, ExternalLink, FileText, History, ListTree, Maximize2, MessageSquare, Minimize2, NotebookText, X } from "lucide-react";
import { ActivityList } from "@/components/ActivityList";
import { metVervangt } from "@/lib/herinnering-tekst";
import { t } from "@/lib/teksten";
import { addSubitemAction, getItemPanel, openNote, setReminderAction } from "@/app/actions";
import { prepareEditor, WorkspaceLink } from "./Preload";
import { EditorLoader } from "@/components/editor/EditorLoader";
import type { Backlink } from "@/lib/backlinks";
import { Popover } from "@/components/database/Popover";
import { ReminderMenu, reminderLabel } from "@/components/database/notes-parts";
import { showToast } from "@/components/Toast";
import { dayKey, schemaForLevel } from "@/lib/db-model";
import { statusDueProperty } from "@/lib/notes-model";
import { RowProperties } from "@/components/database/RowProperties";
import { Comments } from "@/components/Comments";
import { announceRowsChanged } from "@/components/database/useDatabase";
import { TodoSubtasks } from "./TodoSubtasks";
import { useOpenPlek } from "./open-plek";
import { closeItem, ItemLink, readPanelTab, type ItemPanelData, type PanelTab } from "./ItemPanel";

export default function ItemPanelContent({ initial, requestUpdates }: { initial: ItemPanelData; requestUpdates: boolean }) {
  const itemId = initial.id;
  const [data, setData] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState("");
  const [tab, setTab] = useState(() => readPanelTab(requestUpdates));
  const [wide, setWide] = useState(() => readPref("hb-item-wide", "0") === "1");
  const [opening, setOpening] = useState(true);
  const hasSubitems = data.database.isBoard && !data.parent;
  const openCount = data.subitems.filter((s) => s.statusGroup !== "done" && s.statusGroup !== "closed").length;
  const effectiveTab = tab === "subitems" && !hasSubitems ? "updates" : tab;

  useOpenPlek("item", data.database.isBoard ? { id: itemId, naam: data.title || t("item.naamloos") } : null);
  useEffect(() => { setTab(readPanelTab(requestUpdates)); }, [requestUpdates]);
  // De meegeleverde inhoud geldt alleen voor de eerste keer. Bij teruggaan na een
  // tabwissel laden we de actuele gesprekken of tekst, inclusief de laatste bewerkingen.
  useEffect(() => {
    if ((initial.updates && effectiveTab !== "updates") || (initial.document && effectiveTab !== "document")) setOpening(false);
  }, [effectiveTab, initial]);
  const pickTab = (t: PanelTab) => {
    setTab(t);
    writePref("hb-item-tab", t);
  };
  const toggleWide = () => {
    writePref("hb-item-wide", wide ? "0" : "1");
    setWide(!wide);
  };

  const load = () => {
    getItemPanel(itemId).then(
      (r) => (r.ok ? setData(r.item) : setError(r.error)),
      () => setError(t("item.ladenFout")),
    );
  };

  const addSub = async () => {
    const title = adding.trim();
    setAdding("");
    if (!title) return;
    const r = await addSubitemAction(itemId, title);
    if (!r.ok) setError(r.error);
    load();
    announceRowsChanged();
  };

  return (
    <aside className={"item-panel" + (wide ? " is-wide" : "")} aria-label={t("item.titel")}>
      <header className="item-panel-head">
        <nav className="crumbs item-panel-crumbs" aria-label={t("item.locatie")}>
          <WorkspaceLink board={data.database.isBoard} href={`/p/${data.database.id}`}>{data.database.title || t("item.naamloos")}</WorkspaceLink>
          {data.group && (
            <>
              <ChevronRight className="sep" aria-hidden />
              <span className={`chip c-${data.group.color}`}>{data.group.name}</span>
            </>
          )}
        </nav>
        <span className="spacer" />
        <ItemReminder data={data} onChange={(reminder) => setData((d) => ({ ...d, reminder }))} />
        <WorkspaceLink editor className="btn ghost small item-panel-link" aria-label={t("item.alsPagina")} href={`/p/${itemId}`} title={t("item.paginaUitleg")}>
          <ExternalLink aria-hidden /> <span>{t("item.alsPagina")}</span>
        </WorkspaceLink>
        <button type="button" className="icon-btn item-panel-size" aria-label={wide ? t("item.smaller") : t("item.breder")} title={wide ? t("item.smaller") : t("item.breder")} onClick={toggleWide}>
          {wide ? <Minimize2 aria-hidden /> : <Maximize2 aria-hidden />}
        </button>
        <button type="button" className="icon-btn" aria-label={t("item.sluiten")} onClick={closeItem}>
          <X aria-hidden />
        </button>
      </header>

      {error && <p className="db-error" role="alert">{error}</p>}
      <div className="item-panel-body">
        {data.parent && (
          <ItemLink className="item-panel-parent" id={data.parent.id}>
            <CornerLeftUp aria-hidden /> {t(data.database.isBoard ? "item.subitemVan" : "subtaken.hoofdtaak")} <strong>{data.parent.title || t("item.naamloos")}</strong>
          </ItemLink>
        )}
        <h2 className="item-panel-title">{data.title || t("item.naamloos")}</h2>
        <RowProperties
          key={data.id}
          rowId={data.id}
          databaseId={data.ctx.databaseId}
          schema={data.ctx.schema}
          props={data.ctx.props}
          people={data.ctx.people}
          editable={data.editable}
          readOnly={data.ctx.readOnly}
          related={data.ctx.related}
          time={data.ctx.time}
          canCreateOptions={data.ctx.canCreateOptions}
          collapseEmpty
          dueId={statusDueProperty(schemaForLevel(data.ctx.schema, Boolean(data.parent)))?.id}
        />
        {data.subtasks && <TodoSubtasks key={`s-${data.id}`} parentId={data.id} initial={data.subtasks} inPanel />}
        <div className="item-tabs" role="tablist" aria-label={t("item.tabbladen")}>
          <button type="button" role="tab" aria-selected={effectiveTab === "updates"} className={effectiveTab === "updates" ? "active" : ""} onClick={() => pickTab("updates")}>
            <MessageSquare aria-hidden /> {t("updates.titel")}
          </button>
          <button type="button" role="tab" aria-selected={tab === "document"} className={tab === "document" ? "active" : ""} onMouseEnter={prepareEditor} onFocus={prepareEditor} onClick={() => pickTab("document")}>
            <FileText aria-hidden /> {t("item.document")}
          </button>
          <button type="button" role="tab" aria-selected={tab === "activity"} className={tab === "activity" ? "active" : ""} onClick={() => pickTab("activity")}>
            <History aria-hidden /> {t("activiteit.titel")}
          </button>
          {hasSubitems && (
            <button type="button" role="tab" aria-selected={effectiveTab === "subitems"} className={effectiveTab === "subitems" ? "active" : ""} onClick={() => pickTab("subitems")}>
              <ListTree aria-hidden /> {t("item.subitems")}
              {data.subitems.length > 0 && <span className="item-open">{openCount} <span>{t("item.open")}</span></span>}
            </button>
          )}
        </div>
        {effectiveTab === "subitems" && (
          <section className="item-panel-section" aria-label={t("item.subitems")}>
            {data.subitems.length > 0 && (
              <ul className="item-panel-subs">
                {data.subitems.map((s) => (
                  <li key={s.id}>
                    <ItemLink id={s.id}>{s.title || t("item.naamloos")}</ItemLink>
                    {s.statusName ? <span className={`chip c-${s.statusColor ?? "gray"}`}>{s.statusName}</span> : <span className="chip c-gray muted">{t("mijnWerk.geenStatus")}</span>}
                  </li>
                ))}
              </ul>
            )}
            {data.editable && (
              <input autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other"
                className="item-panel-add"
                placeholder={`+ ${t("item.subitemToevoegen")}`}
                aria-label={t("item.subitemToevoegen")}
                value={adding}
                onChange={(e) => setAdding(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void addSub();
                  if (e.key === "Escape") setAdding("");
                }}
              />
            )}
          </section>
        )}
        {effectiveTab === "document" && <ItemDocument key={`d-${data.id}`} itemId={data.id} initial={opening ? initial.document : null} />}
        {effectiveTab === "activity" && (
          <section className="item-panel-section" aria-label={t("activiteit.titel")}>
            <ActivityList key={`a-${data.id}`} rowId={data.id} onReverted={() => (load(), announceRowsChanged())} />
          </section>
        )}
        {effectiveTab === "updates" && (
          <section className="item-panel-section" aria-label={t("updates.titel")}>
            <Comments key={`c-${data.id}`} pageId={data.id} variant="item" initial={opening ? initial.updates : null} />
          </section>
        )}
        <ItemNotes links={data.notes} />
      </div>
    </aside>
  );
}

/** Je eigen herinnering op dit item (R8): alleen jij krijgt hem, ook als je het item niet mag aanpassen. */
function ItemReminder({ data, onChange }: { data: ItemPanelData; onChange: (v: string | null) => void }) {
  const today = dayKey(new Date());
  const scoped = schemaForLevel(data.ctx.schema, Boolean(data.parent));
  const dueProp = statusDueProperty(scoped);
  const due = dueProp ? (((data.ctx.props[dueProp.id] as { start?: string } | null) ?? null)?.start ?? null) : null;
  const set = async (value: string | null) => {
    const before = data.reminder;
    onChange(value);
    try {
      await setReminderAction(data.id, value);
      if (value) showToast(metVervangt(t("item.herinneringBevestigd", { wanneer: reminderLabel(value, today).toLowerCase() }), [before], value, today));
    } catch {
      onChange(before);
      showToast(t("item.herinneringFout"), { error: true });
    }
  };
  return (
    <Popover
      label={data.reminder ? t("item.herinneringOp", { wanneer: reminderLabel(data.reminder, today) }) : t("item.herinnering")}
      trigger={
        <>
          <Bell aria-hidden />
          {data.reminder && <span className="tt-reminder-label">{reminderLabel(data.reminder, today)}</span>}
        </>
      }
      triggerClassName={"btn ghost small tt-reminder-btn" + (data.reminder ? " set" : "")}
      width={280}
    >
      {(close) => <ReminderMenu value={data.reminder} due={due} today={today} onChange={(v) => (close(), void set(v))} />}
    </Popover>
  );
}

/**
 * Notities bij dit item (4.4): pagina's en notities waarin het item staat, bijvoorbeeld als actiepunt uit notulen.
 * Alleen wat je zelf kunt openen; niets als er niets is.
 */
function ItemNotes({ links }: { links: Backlink[] }) {
  if (!links.length) return null;
  return (
    <section className="item-panel-section" aria-label={t("item.notities")}>
      <h3><NotebookText aria-hidden /> {t("item.notities")}</h3>
      <ul className="item-panel-subs">
        {links.map((l) => (
          <li key={l.id}>
            <WorkspaceLink href={`/p/${l.id}`}>
              {l.icon ? <span aria-hidden>{l.icon} </span> : null}
              {l.title}
            </WorkspaceLink>
          </li>
        ))}
      </ul>
    </section>
  );
}

function readPref(key: string, fallback: string): string {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}
function writePref(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* geen opslag: dan niet onthouden */
  }
}

/** Het document van het item (R16): dezelfde tekst als bij Openen als pagina, hier in het paneel. */
function ItemDocument({ itemId, initial }: { itemId: string; initial: ItemPanelData["document"] }) {
  const [doc, setDoc] = useState(initial);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (initial) return;
    let stale = false;
    openNote(itemId).then((d) => !stale && setDoc(d), () => !stale && setFailed(true));
    return () => {
      stale = true;
    };
  }, [itemId, initial]);
  if (failed) return <p className="muted">{t("item.documentFout")}</p>;
  if (!doc) return <p className="muted">{t("item.documentLaden")}</p>;
  return (
    <section className="item-panel-section item-panel-doc" aria-label={t("item.document")}>
      <EditorLoader pageId={itemId} initialState={doc.state} editable={doc.editable} userName={doc.userName} userId={doc.userId} compact />
    </section>
  );
}
