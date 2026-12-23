"use server";

import { z } from "zod";
import { AccessError } from "@/lib/access";
import { requireUser } from "@/lib/session";
import { vereisAfhandelen, vereisLab } from "@/lib/labs";
import type { Stapel } from "@/lib/afhandelen";
import { INBOX_WEERGAVEN, LAB, voegToe } from "@/lib/inbox-nul-model";
import type { InboxPagina, InboxTellers, MeldingStand, RegelStand } from "@/lib/inbox-nul";
import type { InboxRegel } from "@/lib/inbox-nul-model";

/**
 * Inbox naar nul (Labs, besluit 8 en 18): de serveracties van de nieuwe Inbox. Zonder flag weigeren ze netjes ("Dit
 * zit nog in Homebase Labs"). Fouten voor de gebruiker komen als tekst terug; Next verbergt anders de melding.
 */
export type InboxResultaat<T = object> = ({ ok: true } & T) | { ok: false; error: string };

async function veilig<T extends object>(fn: () => Promise<T>): Promise<InboxResultaat<T>> {
  try {
    return { ok: true, ...(await fn()) };
  } catch (e) {
    if (e instanceof AccessError) return { ok: false, error: e.message };
    if (e instanceof z.ZodError) return { ok: false, error: e.issues[0]?.message ?? "Deze invoer klopt niet." };
    console.error("Inbox naar nul:", e);
    return { ok: false, error: "Dat is niet gelukt. Probeer het zo nog eens." };
  }
}

async function tester() {
  const user = await requireUser();
  await vereisLab(user, LAB);
  return user;
}

/** Afhandelen, later en ongedaan maken: ook voor "Even afhandelen" op de telefoon (Labs, `mobiel-duim`). */
async function testerOfDuim() {
  const user = await requireUser();
  await vereisAfhandelen(user);
  return user;
}

const lib = () => import("@/lib/inbox-nul");

/** De stapel van "Even afhandelen" opnieuw: terug van een item, na een tijdje weg, of voor de rest van de Inbox. */
export async function afhandelStapelAction(): Promise<InboxResultaat<Stapel>> {
  return veilig(async () => {
    const user = await requireUser();
    await vereisLab(user, "mobiel-duim");
    return (await import("@/lib/afhandelen")).haalStapel(user);
  });
}

/**
 * Eén bladzijde regels van een weergave (Te doen, Later, Afgehandeld, Vermeldingen, Toegewezen, Bewaard). Met `aantal`
 * zoveel regels als er al stonden (stil verversen na "Meer laden"), in stukken van honderd.
 */
export async function haalInboxAction(weergave: string, vanaf = 0, zoek = "", aantal?: number): Promise<InboxResultaat<InboxPagina>> {
  return veilig(async () => {
    const user = await tester();
    const l = await lib();
    const basis = { weergave: z.enum(INBOX_WEERGAVEN).parse(weergave), zoek: z.string().max(200).parse(zoek) };
    const begin = z.number().int().min(0).max(10_000).parse(vanaf);
    const samen = z.number().int().min(1).max(1000).optional().parse(aantal);
    let p = await l.haalInbox(user, { ...basis, vanaf: begin, aantal: samen });
    for (let gehad = 100; samen && p.meer && gehad < samen; gehad += 100) {
      const erbij = await l.haalInbox(user, { ...basis, vanaf: begin + gehad, aantal: samen - gehad });
      p = { ...erbij, regels: voegToe(p.regels, erbij.regels) };
    }
    return p;
  });
}

type Gewijzigd = { standen: MeldingStand[]; tellers: InboxTellers };

/** Afhandelen: alle meldingen van dit item (of deze id's, of alles in Te doen) op gelezen. `regels`: hoeveel items dat waren. */
export async function handelAfAction(doel: { pageId?: string | null; ids?: string[]; alles?: boolean }): Promise<InboxResultaat<Gewijzigd & { regels: number }>> {
  return veilig(async () => {
    const user = await testerOfDuim();
    const l = await lib();
    const standen = await l.handelAf(user, l.doelSchema.parse(doel));
    const [tellers, regels] = await Promise.all([l.inboxTellers(user), doel.alles ? l.aantalRegels(user, standen.map((s) => s.id)) : 1]);
    return { standen, tellers, regels };
  });
}

/** Terug naar Te doen (vanuit Afgehandeld of een filter): weer ongelezen. */
export async function terugNaarTeDoenAction(doel: { pageId?: string | null; ids?: string[] }): Promise<InboxResultaat<Gewijzigd>> {
  return veilig(async () => {
    const user = await tester();
    const l = await lib();
    const standen = await l.terugNaarTeDoen(user, l.doelSchema.parse(doel));
    return { standen, tellers: await l.inboxTellers(user) };
  });
}

/** Later: tot een moment, en standaard "of eerder als er iets gebeurt". */
export async function zetOpLaterAction(doel: { pageId?: string | null; ids?: string[] }, later: { tot: string; ofEerder: boolean }): Promise<InboxResultaat<Gewijzigd>> {
  return veilig(async () => {
    const user = await testerOfDuim();
    const l = await lib();
    const w = z.object({ tot: z.iso.datetime({ offset: true }), ofEerder: z.boolean() }).parse(later);
    const standen = await l.zetOpLater(user, l.doelSchema.parse(doel), w);
    return { standen, tellers: await l.inboxTellers(user) };
  });
}

/** Ongedaan maken: de meldingen terug zoals ze stonden. */
export async function herstelAction(standen: MeldingStand[]): Promise<InboxResultaat<{ n: number; tellers: InboxTellers }>> {
  return veilig(async () => {
    const user = await testerOfDuim();
    const l = await lib();
    const n = await l.herstel(user, standen);
    return { n, tellers: await l.inboxTellers(user) };
  });
}

/** Eén regel opnieuw ophalen (na het zijpaneel: misschien las je daar al iets). */
export async function vernieuwRegelAction(weergave: string, key: string): Promise<InboxResultaat<{ regel: InboxRegel | null; tellers: InboxTellers }>> {
  return veilig(async () => {
    const user = await tester();
    const l = await lib();
    const k = z.union([z.uuid(), z.string().regex(/^n:[0-9a-f-]{36}$/i)]).parse(key);
    const [regel, tellers] = await Promise.all([l.regelVoor(user, z.enum(INBOX_WEERGAVEN).parse(weergave), k), l.inboxTellers(user)]);
    return { regel, tellers };
  });
}

/** Antwoorden in de regel: de laatste twee updates, en van een item de status, wie erbij staat en de deadline. */
export async function regelStandAction(pageId: string): Promise<InboxResultaat<{ stand: RegelStand }>> {
  return veilig(async () => {
    const user = await tester();
    return { stand: await (await lib()).regelStand(user, z.uuid().parse(pageId)) };
  });
}

/** "Ik pak het op" (besluit 24): jij in de personenkolom van het item. */
export async function pakOpAction(pageId: string): Promise<InboxResultaat<{ kolom: string; propId: string; voor: string[]; al: boolean }>> {
  return veilig(async () => {
    const user = await tester();
    return (await lib()).pakOp(user, z.uuid().parse(pageId));
  });
}

export async function zetPersonenTerugAction(pageId: string, propId: string, waarde: string[]): Promise<InboxResultaat> {
  return veilig(async () => {
    const user = await tester();
    await (await lib()).zetPersonenTerug(user, z.uuid().parse(pageId), z.string().min(1).max(100).parse(propId), z.array(z.uuid()).max(100).parse(waarde));
    return {};
  });
}

/** M of "Mijn dag" in het menu: op je lijst voor vandaag, of eraf. Zonder `op` wisselt het. */
export async function mijnDagAction(pageId: string, op?: boolean): Promise<InboxResultaat<{ op: boolean }>> {
  return veilig(async () => {
    const user = await tester();
    return { op: await (await lib()).wisselMijnDag(user, z.uuid().parse(pageId), z.boolean().optional().parse(op)) };
  });
}

/** Voor de nul-staat: hoeveel er vandaag in Mijn werk staat. */
export async function vandaagInMijnWerkAction(): Promise<InboxResultaat<{ n: number }>> {
  return veilig(async () => {
    const user = await tester();
    return { n: await (await lib()).vandaagInMijnWerk(user) };
  });
}
