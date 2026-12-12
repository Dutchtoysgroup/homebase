"use client";

import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import type { ComponentPropsWithoutRef } from "react";

const loadPanel = () => import("./ItemPanelContent");
const ItemPanelContent = dynamic(loadPanel, { ssr: false });

const UUID = /^[0-9a-f-]{36}$/i;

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
  if (!itemId || !UUID.test(itemId)) return null;
  return <ItemPanelContent key={itemId} itemId={itemId} />;
}
