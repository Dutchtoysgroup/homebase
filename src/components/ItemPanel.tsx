"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useState, type ComponentPropsWithoutRef } from "react";
import { X } from "lucide-react";
import { getItemPanel } from "@/app/actions";
import { t } from "@/lib/teksten";
import { announceNotificationsRead } from "@/lib/notification-events";
import { isTempId } from "@/lib/optimistisch";
import { prepareEditor } from "./Preload";
import { Bone, SkeletonLines } from "./Skeletons";

const loadPanel = () => import("./ItemPanelContent");

const UUID = /^[0-9a-f-]{36}$/i;

export type ItemPanelData = Extract<Awaited<ReturnType<typeof getItemPanel>>, { ok: true }>["item"];
export type PanelTab = "updates" | "document" | "subitems" | "activity";

export function readPanelTab(requestUpdates: boolean): PanelTab {
  if (!requestUpdates) {
    try {
      const tab = localStorage.getItem("hb-item-tab");
      if (tab === "document" || tab === "subitems" || tab === "activity") return tab;
    } catch { /* browser zonder opslag */ }
  }
  return "updates";
}

/** Het paneel leest zelf zijn gegevens. Laat het bord, de filters en de scrollpositie tijdens het openen met rust. */
export function openItem(id: string, updates = false) {
  const url = new URL(window.location.href);
  url.searchParams.set("item", id);
  if (updates) url.searchParams.set("tab", "updates");
  else url.searchParams.delete("tab");
  if (url.href !== window.location.href) window.history.pushState(null, "", url);
}

export function closeItem() {
  const url = new URL(window.location.href);
  url.searchParams.delete("item");
  url.searchParams.delete("tab");
  window.history.replaceState(null, "", url);
}

// Een gewone link voor openen in een nieuw tabblad, kopiëren en zonder JS. Geen Next-prefetch van de
// hele pagina per zichtbare rij. Bij aanwijzen laden we alleen de code van het paneel alvast.
const preparePanel = () => void loadPanel().catch(() => {});
export function ItemLink({ id, updates, onClick, ...props }: Omit<ComponentPropsWithoutRef<"a">, "href"> & { id: string; updates?: boolean }) {
  return (
    <a
      {...props}
      href={`?item=${id}${updates ? "&tab=updates" : ""}`}
      onPointerEnter={preparePanel}
      onFocus={preparePanel}
      onClick={(e) => {
        onClick?.(e);
        if (e.defaultPrevented || e.button !== 0 || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.currentTarget.target) return;
        e.preventDefault();
        openItem(id, updates);
      }}
    />
  );
}

/** Het itempaneel (4.2) werkt ook bij een gedeelde link en met de terugknop. */
export function ItemPanelHost() {
  const params = useSearchParams();
  const itemId = params.get("item");
  // Een tijdelijk id (F6): het item wordt nog gemaakt. Het paneel staat al open en laadt zodra het echte id er is.
  if (!itemId || !(UUID.test(itemId) || isTempId(itemId))) return null;
  return <Panel key={itemId} itemId={itemId} requestUpdates={params.get("tab") === "updates"} />;
}

/** Alleen bij daadwerkelijk openen gegevens ophalen, tegelijkertijd met de code. */
function Panel({ itemId, requestUpdates }: { itemId: string; requestUpdates: boolean }) {
  const [ready, setReady] = useState<{ Content: Awaited<ReturnType<typeof loadPanel>>["default"]; item: ItemPanelData }>();
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [initialRequest] = useState(requestUpdates);

  useEffect(() => {
    if (isTempId(itemId)) return;
    let stale = false;
    const tab = readPanelTab(initialRequest);
    if (tab === "document") prepareEditor();
    Promise.all([loadPanel(), getItemPanel(itemId, tab === "updates" || tab === "document" ? tab : undefined)]).then(
      ([module, result]) => {
        if (stale) return;
        if (result.ok) {
          setReady({ Content: module.default, item: result.item });
          announceNotificationsRead(result.readNotifications);
        }
        else setError(result.error);
      },
      () => { if (!stale) setError(t("item.ladenFout")); },
    );
    return () => { stale = true; };
  }, [itemId, initialRequest, retry]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable='true'], [role='dialog'], [role='menu'], [role='listbox']")) return;
      e.preventDefault();
      e.stopPropagation();
      closeItem();
    };
    // Het bord houdt toetsen tegen voor de editor eromheen. Luister op document zodat Escape
    // ook werkt als de focus nog op de aangeklikte rij staat, ná de handlers van velden en menu's.
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  if (ready) return <ready.Content initial={ready.item} requestUpdates={requestUpdates} />;
  return (
    <aside className="item-panel" aria-label={t("item.titel")}>
      <header className="item-panel-head">
        <span className="spacer" />
        <button type="button" className="icon-btn" aria-label={t("item.sluiten")} onClick={closeItem}><X aria-hidden /></button>
      </header>
      {error ? (
        <div className="item-panel-body">
          <p className="db-error" role="alert">{error}</p>
          <button type="button" className="btn" onClick={() => { setError(""); setRetry((n) => n + 1); }}>{t("verbinding.opnieuw")}</button>
        </div>
      ) : (
        <div className="item-panel-body delayed" aria-busy="true" aria-label={t("item.laden")}>
          <Bone w="54%" h={25} /><SkeletonLines count={5} />
        </div>
      )}
    </aside>
  );
}
