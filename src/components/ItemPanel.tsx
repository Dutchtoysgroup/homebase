"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ChevronRight, CornerLeftUp, ExternalLink, ListTree, X } from "lucide-react";
import { addSubitemAction, getItemPanel } from "@/app/actions";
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

  return (
    <aside className="item-panel" aria-label="Item">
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
        <Link className="btn ghost small" href={`/p/${itemId}`} title="Openen als pagina, met het document van dit item">
          <ExternalLink aria-hidden /> Openen als pagina
        </Link>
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

          {data.database.isBoard && !data.parent && (
            <section className="item-panel-section" aria-label="Subitems">
              <h3><ListTree aria-hidden /> Subitems {data.subitems.length > 0 && <span className="muted">({data.subitems.filter((s) => s.statusGroup !== "done" && s.statusGroup !== "closed").length} open)</span>}</h3>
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

          <section className="item-panel-section" aria-label="Updates">
            <Comments key={`c-${data.id}`} pageId={data.id} variant="item" />
          </section>
        </div>
      )}
    </aside>
  );
}
