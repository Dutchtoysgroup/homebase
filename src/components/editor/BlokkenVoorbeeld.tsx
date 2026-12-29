"use client";

import type { ReactNode } from "react";
import { LIVE_BLOCKS } from "@/lib/dashboard-model";
import { t } from "@/lib/teksten";

/**
 * Blokken van een pagina als eenvoudige tekst, voor het voorbeeld van een eigen sjabloon in de galerij. Bewust geen tweede
 * editor: die is zwaar, en hier hoef je alleen te zien wat je krijgt. Onbekende blokken tonen hun tekst.
 */
type Blok = { type: string; props?: Record<string, unknown>; content?: unknown; children?: Blok[] };

function tekst(inhoud: unknown): string {
  if (typeof inhoud === "string") return inhoud;
  if (!Array.isArray(inhoud)) return "";
  return inhoud
    .map((i: { type?: string; text?: string; content?: unknown; props?: { kind?: string; label?: string } }) =>
      i.type === "mention" ? (i.props?.kind === "page" ? "" : "@") + (i.props?.label ?? "") : (i.text ?? tekst(i.content)))
    .join("");
}

const LIJST: Record<string, string> = { bulletListItem: "", toggleListItem: "", checkListItem: "sjab-vink" };

export function BlokkenVoorbeeld({ blokken }: { blokken: Blok[] }) {
  const uit: ReactNode[] = [];
  for (let i = 0; i < blokken.length; i++) {
    const b = blokken[i]!;
    // Regels van dezelfde lijst horen in één lijst: anders begint elke stap weer bij 1.
    if (b.type in LIJST || b.type === "numberedListItem") {
      const samen = [b];
      while (blokken[i + 1]?.type === b.type) samen.push(blokken[++i]!);
      const regels = samen.map((x, j) => <li key={j}>{tekst(x.content)}{x.children?.length ? <BlokkenVoorbeeld blokken={x.children} /> : null}</li>);
      uit.push(b.type === "numberedListItem" ? <ol key={i}>{regels}</ol> : <ul key={i} className={LIJST[b.type] || undefined}>{regels}</ul>);
      continue;
    }
    uit.push(<Los key={i} b={b} />);
  }
  return <>{uit}</>;
}

function Los({ b }: { b: Blok }) {
  const onder = b.children?.length ? <BlokkenVoorbeeld blokken={b.children} /> : null;
  if ((LIVE_BLOCKS as readonly string[]).includes(b.type)) return <p className="sjab-los">{t("teamsjabloon.bord")}</p>;
  if (b.type === "image" && typeof b.props?.url === "string" && b.props.url.startsWith("/api/files/")) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={b.props.url} alt={String(b.props.caption || t("teamsjabloon.afbeelding"))} loading="lazy" />;
  }
  if (["image", "file", "video", "audio"].includes(b.type)) return <p className="sjab-los">{String(b.props?.name || t(b.type === "image" ? "teamsjabloon.afbeelding" : "teamsjabloon.bestand"))}</p>;
  if (b.type === "table") {
    const rijen = ((b.content as { rows?: { cells: unknown[] }[] })?.rows ?? []).map((r) => r.cells.map((c) => tekst(Array.isArray(c) || typeof c === "string" ? c : (c as { content?: unknown }).content)));
    return <table><tbody>{rijen.map((r, i) => <tr key={i}>{r.map((c, j) => (i ? <td key={j}>{c}</td> : <th key={j} scope="col">{c}</th>))}</tr>)}</tbody></table>;
  }
  const regel = tekst(b.content);
  if (b.type === "heading") return <><h4>{regel}</h4>{onder}</>;
  if (b.type === "quote") return <><p className="muted">{regel}</p>{onder}</>;
  return <>{regel && <p>{regel}</p>}{onder}</>;
}
