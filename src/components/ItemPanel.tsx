"use client";

import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";

const ItemPanelContent = dynamic(() => import("./ItemPanelContent"), { ssr: false });

const UUID = /^[0-9a-f-]{36}$/i;

/** Link die een item in het paneel opent: de huidige pagina met ?item=<id> erbij (zo werkt de terugknop ook). */
export function itemHref(id: string) {
  return `?item=${id}`;
}

/**
 * Het itempaneel (4.2): een item rechts in beeld, zoals de itemkaart in Monday, te openen vanaf het bord, Mijn werk
 * en elke andere pagina met ?item=<id> in de URL. De inhoud wordt pas geladen als er echt een item open staat.
 */
export function ItemPanelHost() {
  const params = useSearchParams();
  const itemId = params.get("item");
  if (!itemId || !UUID.test(itemId)) return null;
  return <ItemPanelContent key={itemId} itemId={itemId} />;
}
