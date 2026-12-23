import type { Task } from "./databases";
import type { InboxRegel } from "./inbox-nul-model";
import { lateTasks, myWorkSections } from "./my-work-model";

/**
 * "Even afhandelen" op de telefoon (Labs, `mobiel-duim`; MOB-13): wat op jou wacht, als stapel met één kaart tegelijk.
 * Het pure model: welke kaarten, en in welke volgorde.
 *
 * - Nieuws: een regel uit de Inbox (Te doen). Afhandelen raakt alleen je melding, nooit het item.
 * - Taak: werk dat te laat is, of waar alleen een herinnering bij hoort. Gedaan vinkt het echt af.
 *
 * Een herinnering bij open werk is dus geen nieuws maar het werk zelf: anders zou je de melding wegtikken en dezelfde
 * taak een kaart later weer zien. Heeft een item nieuws én is het te laat, dan staan die twee kaarten na elkaar.
 */
export interface Kaart {
  key: string;
  regel: InboxRegel | null;
  taak: Task | null;
}

/** Alleen herinneringen: de regel gaat over het werk, niet over iets wat een collega deed. */
const alleenHerinnering = (r: InboxRegel) => Boolean(r.soorten.herinnering) && Object.keys(r.soorten).length === 1;

/** `nu` is een lokaal moment (JJJJ-MM-DDTuu:mm), net als de herinneringen zelf. */
export function bouwKaarten(regels: readonly InboxRegel[], taken: Task[], nu: string): Kaart[] {
  const vandaag = nu.slice(0, 10);
  const open = new Map(taken.map((t) => [t.id, t]));
  // Een herinnering in de toekomst: je zette dit al op later. Dan vragen we er nu niet nog eens om.
  const vak = myWorkSections(taken, vandaag).find((s) => s.key === "overdue");
  const laat = new Map((vak ? lateTasks(vak, vandaag) : []).filter((t) => !t.reminder || t.reminder <= nu).map((t) => [t.id, t]));
  const uit: Kaart[] = [];
  const taak = (t: Task, regel: InboxRegel | null) => {
    laat.delete(t.id);
    uit.push({ key: `t:${t.id}`, regel, taak: t });
  };
  for (const r of regels) {
    const t = r.pageId ? open.get(r.pageId) : undefined;
    if (t && alleenHerinnering(r)) taak(t, r);
    else {
      uit.push({ key: `m:${r.key}`, regel: r, taak: null });
      if (t && laat.has(t.id)) taak(t, null);
    }
  }
  for (const t of [...laat.values()].sort((a, b) => a.day!.localeCompare(b.day!))) taak(t, null);
  return uit;
}

/** De kaart van deze regel vooraan (een tik op een pushmelding); de rest blijft in dezelfde volgorde. */
export function vooraan(kaarten: readonly Kaart[], regelKey: string): Kaart[] {
  const eerst = kaarten.find((k) => k.regel?.key === regelKey);
  return eerst ? [eerst, ...kaarten.filter((k) => k !== eerst)] : [...kaarten];
}

const itemVan = (k: Kaart) => k.taak?.id ?? k.regel?.pageId ?? k.key;

/**
 * Opnieuw opgehaald (terug van een item, of na een tijd weg): de volgorde blijft, wat elders klaar is valt weg en wat
 * nieuw is komt achteraan. Las je het nieuws en blijft alleen het werk zelf over, dan komt die kaart op dezelfde plek.
 * `bezig` zijn kaarten waarvan de server het antwoord nog niet gaf: die blijven weg.
 */
export function ververs(huidig: readonly Kaart[], nieuw: readonly Kaart[], bezig: ReadonlySet<string>): { kaarten: Kaart[]; weg: Set<string> } {
  const vers = new Map(nieuw.map((k) => [k.key, k]));
  const bekend = new Set(huidig.map((k) => k.key));
  const erbij = new Map(nieuw.filter((k) => !bekend.has(k.key)).map((k) => [itemVan(k), k]));
  const kaarten = huidig.flatMap((k) => {
    const zelf = vers.get(k.key) ?? k;
    const opvolger = vers.has(k.key) ? undefined : erbij.get(itemVan(k));
    if (!opvolger) return [zelf];
    erbij.delete(itemVan(k));
    return [zelf, opvolger];
  });
  return {
    kaarten: [...kaarten, ...erbij.values()],
    weg: new Set(huidig.filter((k) => !vers.has(k.key) || bezig.has(k.key)).map((k) => k.key)),
  };
}
