"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Bell, ChevronRight, CornerLeftUp, ExternalLink, FileText, History, ListTree, Maximize2, MessageSquare, Minimize2, NotebookText, X } from "lucide-react";
import { ActivityList } from "@/components/ActivityList";
import { t } from "@/lib/teksten";
import { addSubitemAction, getBacklinksAction, getItemPanel, openNote, setReminderAction } from "@/app/actions";
import { EditorLoader } from "@/components/editor/EditorLoader";
import type { Backlink } from "@/lib/backlinks";
import { Popover } from "@/components/database/Popover";
import { ReminderMenu, reminderLabel } from "@/components/database/notes-parts";
import { showToast } from "@/components/Toast";
import { dayKey, schemaForLevel } from "@/lib/db-model";
import { statusDueProperty } from "@/lib/notes-model";
import { LazyRowProperties as RowProperties } from "@/components/database/Lazy";
import { Comments } from "@/components/Comments";
import { announceRowsChanged } from "@/components/database/useDatabase";
import type { ItemPanelData } from "@/lib/databases";

const UUID = /^[0-9a-f-]{36}$/i;

/** Link die een item in het paneel opent: de huidige pagina met ?item=<id> erbij (zo werkt de terugknop ook). */
export function itemHref(id: string) {
  return `?item=${id}`;
}

/**
 * Het itempaneel (4.2): een item rechts in beeld, zoals de itemkaart in Monday, te openen vanaf het bord, Mijn werk
 * en elke andere pagina met ?item=<id> in de URL. Velden, het hoofditem, subitems en updates; "Openen als pagina" voor
 * het document van het item.
 */
export function ItemPanelHost() {
  const params = useSearchParams();
  const itemId = params.get("item");
  if (!itemId || !UUID.test(itemId)) return null;
  return <ItemPanel key={itemId} itemId={itemId} />;
}

function ItemPanel({ itemId }: { itemId: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [data, setData] = useState<ItemPanelData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState("");
  // Tabbladen (4.2, R16) en groot maken; allebei onthouden in deze browser.
  const [tab, setTab] = useState<PanelTab>("updates");
  const [wide, setWide] = useState(false);
  // Pas na het laden lezen: het paneel wordt ook op de server getekend, en daar is geen opslag.
  useEffect(() => {
    setTab(readPref("hb-item-tab", "updates") as PanelTab);
    setWide(readPref("hb-item-wide", "0") === "1");
  }, []);
  const pickTab = (t: PanelTab) => {
    setTab(t);
    writePref("hb-item-tab", t);
  };
  const toggleWide = () => {
    writePref("hb-item-wide", wide ? "0" : "1");
    setWide(!wide);
  };

  const load = useCallback(() => {
    getItemPanel(itemId).then(
      (r) => (r.ok ? setData(r.item) : setError(r.error)),
      () => setError("Dit item kon niet geladen worden."),
    );
  }, [itemId]);
  useEffect(load, [load]);

  const close = useCallback(() => {
    const next = new URLSearchParams(params.toString());
    next.delete("item");
    const q = next.toString();
    router.replace(q ? `${pathname}?${q}` : pathname, { scroll: false });
  }, [params, pathname, router]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Escape sluit het paneel, behalve als je in een veld of menu bezig bent.
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest("input, textarea, [contenteditable='true'], [role='dialog'], [role='menu'], [role='listbox']")) return;
      close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);

  const addSub = async () => {
    const title = adding.trim();
    setAdding("");
    if (!title) return;
    const r = await addSubitemAction(itemId, title);
    if (!r.ok) setError(r.error);
    load();
    announceRowsChanged();
  };

  const effectiveTab: PanelTab = tab === "subitems" && !(data?.database.isBoard && !data?.parent) ? "updates" : tab;
  return (
    <aside className={"item-panel" + (wide ? " is-wide" : "")} aria-label="Item">
      <header className="item-panel-head">
        <nav className="crumbs item-panel-crumbs" aria-label="Waar dit item staat">
          {data && (
            <>
              <Link href={`/p/${data.database.id}`}>{data.database.title || "Naamloos"}</Link>
              {data.group && (
                <>
                  <ChevronRight className="sep" aria-hidden />
                  <span className={`chip c-${data.group.color}`}>{data.group.name}</span>
                </>
              )}
            </>
          )}
        </nav>
        <span className="spacer" />
        {data && <ItemReminder data={data} onChange={(reminder) => setData((d) => (d ? { ...d, reminder } : d))} />}
        <Link className="btn ghost small" href={`/p/${itemId}`} title="Openen als pagina, met het document van dit item">
          <ExternalLink aria-hidden /> Openen als pagina
        </Link>
        <button type="button" className="icon-btn" aria-label={wide ? "Paneel smaller maken" : "Paneel groot maken"} title={wide ? "Smaller" : "Groot maken"} onClick={toggleWide}>
          {wide ? <Minimize2 aria-hidden /> : <Maximize2 aria-hidden />}
        </button>
        <button type="button" className="icon-btn" aria-label="Paneel sluiten" onClick={close}>
          <X aria-hidden />
        </button>
      </header>

      {error && <p className="db-error" role="alert">{error}</p>}
      {!data && !error && <div className="item-panel-body muted">Laden…</div>}
      {data && (
        <div className="item-panel-body">
          {data.parent && (
            <Link className="item-panel-parent" href={itemHref(data.parent.id)} scroll={false}>
              <CornerLeftUp aria-hidden /> Subitem van <strong>{data.parent.title || "Naamloos"}</strong>
            </Link>
          )}
          <h2 className="item-panel-title">{data.title || "Naamloos"}</h2>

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
          />

          <div className="item-tabs" role="tablist" aria-label="Wat tonen">
            <button type="button" role="tab" aria-selected={tab === "updates"} className={tab === "updates" ? "active" : ""} onClick={() => pickTab("updates")}>
              <MessageSquare aria-hidden /> Updates
            </button>
            <button type="button" role="tab" aria-selected={tab === "document"} className={tab === "document" ? "active" : ""} onClick={() => pickTab("document")}>
              <FileText aria-hidden /> Document
            </button>
            <button type="button" role="tab" aria-selected={tab === "activity"} className={tab === "activity" ? "active" : ""} onClick={() => pickTab("activity")}>
              <History aria-hidden /> {t("activiteit.titel")}
            </button>
            {data.database.isBoard && !data.parent && (
              <button type="button" role="tab" aria-selected={effectiveTab === "subitems"} className={effectiveTab === "subitems" ? "active" : ""} onClick={() => pickTab("subitems")}>
                <ListTree aria-hidden /> Subitems{data.subitems.length > 0 && <span className="muted"> · {data.subitems.filter((s) => s.statusGroup !== "done" && s.statusGroup !== "closed").length} open</span>}
              </button>
            )}
          </div>

          {effectiveTab === "subitems" && (
            <section className="item-panel-section" aria-label="Subitems">
              {data.subitems.length > 0 && (
                <ul className="item-panel-subs">
                  {data.subitems.map((s) => (
                    <li key={s.id}>
                      <Link href={itemHref(s.id)} scroll={false}>{s.title || "Naamloos"}</Link>
                      {s.statusName ? <span className={`chip c-${s.statusColor ?? "gray"}`}>{s.statusName}</span> : <span className="chip c-gray muted">Geen status</span>}
                    </li>
                  ))}
                </ul>
              )}
              {data.editable && (
                <input autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other"
                  className="item-panel-add"
                  placeholder="+ Subitem toevoegen"
                  aria-label="Subitem toevoegen"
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
          {effectiveTab === "document" && <ItemDocument key={`d-${data.id}`} itemId={data.id} />}
          {effectiveTab === "activity" && (
            <section className="item-panel-section" aria-label={t("activiteit.titel")}>
              <ActivityList key={`a-${data.id}`} rowId={data.id} onReverted={() => (load(), announceRowsChanged())} />
            </section>
          )}
          {effectiveTab === "updates" && (
            <section className="item-panel-section" aria-label="Updates">
              <Comments key={`c-${data.id}`} pageId={data.id} variant="item" />
            </section>
          )}
          <ItemNotes key={`n-${data.id}`} itemId={data.id} />
        </div>
      )}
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
      if (value) showToast(`Herinnering: ${reminderLabel(value, today).toLowerCase()}`);
    } catch {
      onChange(before);
      showToast("De herinnering kon niet worden opgeslagen.", { error: true });
    }
  };
  return (
    <Popover
      label={data.reminder ? `Herinnering ${reminderLabel(data.reminder, today)} (alleen voor jou)` : "Herinnering (alleen voor jou)"}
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
function ItemNotes({ itemId }: { itemId: string }) {
  const [links, setLinks] = useState<Backlink[] | null>(null);
  useEffect(() => {
    let stale = false;
    getBacklinksAction(itemId).then((r) => !stale && r.ok && setLinks(r.links.filter((l) => l.via === "tekst")), () => {});
    return () => {
      stale = true;
    };
  }, [itemId]);
  if (!links?.length) return null;
  return (
    <section className="item-panel-section" aria-label="Notities">
      <h3><NotebookText aria-hidden /> Notities</h3>
      <ul className="item-panel-subs">
        {links.map((l) => (
          <li key={l.id}>
            <Link href={`/p/${l.id}`}>
              {l.icon ? <span aria-hidden>{l.icon} </span> : null}
              {l.title}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

type PanelTab = "updates" | "document" | "subitems" | "activity";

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
function ItemDocument({ itemId }: { itemId: string }) {
  const [doc, setDoc] = useState<Awaited<ReturnType<typeof openNote>> | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let stale = false;
    openNote(itemId).then((d) => !stale && setDoc(d), () => !stale && setFailed(true));
    return () => {
      stale = true;
    };
  }, [itemId]);
  if (failed) return <p className="muted">Het document kon niet geladen worden.</p>;
  if (!doc) return <p className="muted">Laden…</p>;
  return (
    <section className="item-panel-section item-panel-doc" aria-label="Document">
      <EditorLoader pageId={itemId} initialState={doc.state} editable={doc.editable} userName={doc.userName} userId={doc.userId} compact />
    </section>
  );
}
