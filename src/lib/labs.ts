import "server-only";
import { cache } from "react";
import { asc, eq, inArray, like } from "drizzle-orm";
import { db } from "@/db";
import { appSettings, auditLog, users } from "@/db/schema";
import { AccessError, type CurrentUser } from "./access";
import { t } from "./teksten";
import { labInstelling, labWijziging, parseLabs } from "./labs-validatie";
import {
  LABS_BIJ_NIEUW,
  LAB_FLAGS,
  isLabFlag,
  isLabTester,
  labAan,
  labBijNieuw,
  labNaam,
  labUitleg,
  labVoorJou,
  labsAan,
  mijnLabs,
  pasLabAan,
  type LabFase,
  type LabFlag,
  type LabInstelling,
  type LabsInstellingen,
  type MijnLab,
} from "./labs-model";

/**
 * Homebase Labs op de server: lezen (één keer per verzoek), controleren, en de twee manieren om iets te wijzigen:
 * een beheerder (zetLab) en een tester voor zichzelf (zelfUitzetten). Het model staat in labs-model.ts.
 *
 * "Bekijk als": geef de gebruiker uit requireUser mee; dat is dan de testgebruiker, zodat een beheerder beide
 * toestanden kan zien met een testgebruiker die wel of niet tester is.
 */

const KEY = "labs";

async function leesLabs(): Promise<LabsInstellingen> {
  const [row] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, KEY));
  return parseLabs(row?.value);
}

/** De instellingen van Labs, één keer per verzoek gelezen (zoals getUserCached). */
export const labsInstellingen = cache(leesLabs);

/** Een account van na de neutrale start (besluit 39): de regel `nieuw:<id>` blijft altijd staan, zie nieuw-account.ts. */
const nieuwSleutel = (userId: string) => `nieuw:${userId}`;
const leesNieuw = async (userId: string) =>
  (await db.select({ key: appSettings.key }).from(appSettings).where(eq(appSettings.key, nieuwSleutel(userId)))).length > 0;
const isNieuw = cache(leesNieuw);

/** Welke Labs-functies staan aan voor deze gebruiker? */
export async function labsVoor(user: Pick<CurrentUser, "id">): Promise<Set<LabFlag>> {
  const [inst, nieuw] = await Promise.all([labsInstellingen(), isNieuw(user.id)]);
  return new Set(labsAan(user.id, inst, nieuw));
}

/** Staat deze ene functie aan voor deze gebruiker? */
export async function labVoor(user: Pick<CurrentUser, "id">, flag: LabFlag): Promise<boolean> {
  const [inst, nieuw] = await Promise.all([labsInstellingen(), LABS_BIJ_NIEUW.includes(flag) && isNieuw(user.id)]);
  return labAan(flag, user.id, inst, nieuw);
}

/** Van welke functies is deze gebruiker tester? Voor het label Labs en de regel "Je doet mee aan Labs". */
export async function labsTestVoor(user: Pick<CurrentUser, "id">): Promise<LabFlag[]> {
  const inst = await labsInstellingen();
  return LAB_FLAGS.filter((f) => isLabTester(f, user.id, inst));
}

/**
 * Voor serveracties en API-tools van een Labs-functie: gooit een nette fout als hij voor deze gebruiker niet aan
 * staat. De tool staat wel altijd in de lijst (besluit 18).
 */
export async function vereisLab(user: Pick<CurrentUser, "id">, flag: LabFlag): Promise<void> {
  if (!(await labVoor(user, flag))) throw new AccessError(t("labs.nogInLabs"));
}

/** Afhandelen en op later zetten per item: met de nieuwe Inbox, of met "Even afhandelen" op de telefoon. */
export async function vereisAfhandelen(user: Pick<CurrentUser, "id">): Promise<void> {
  if (!(await labVoor(user, "mobiel-duim"))) await vereisLab(user, "inbox-naar-nul");
}

/** Het blok in Instellingen: wat staat voor jou aan, of heb je zelf uitgezet. */
export async function mijnLabsVoor(user: Pick<CurrentUser, "id">): Promise<MijnLab[]> {
  const [inst, nieuw] = await Promise.all([labsInstellingen(), isNieuw(user.id)]);
  return mijnLabs(user.id, inst, nieuw);
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** De opgeslagen instellingen met de rij op slot, zodat een beheerder en een tester die tegelijk klikken niets verliezen. */
async function opSlot(tx: Tx, wie: string): Promise<Record<string, unknown>> {
  await tx.insert(appSettings).values({ key: KEY, value: {}, updatedBy: wie }).onConflictDoNothing();
  const [row] = await tx.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, KEY)).for("update");
  return isObject(row?.value) ? { ...row.value } : {};
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function vereisBeheerder(actor: CurrentUser) {
  if (!actor.isAdmin || !actor.active) throw new AccessError(t("labs.alleenBeheerders"));
}

function vereisFlag(flag: string): asserts flag is LabFlag {
  if (!isLabFlag(flag)) throw new AccessError(t("labs.onbekend", { flag: String(flag).slice(0, 60) }));
}

/**
 * Beheer: fase, testers of de lijst "uit" van één flag. Alleen wat meegegeven wordt, verandert. Testers en "uit"
 * moeten bestaande gebruikers zijn. Elke wijziging komt in het beheerlog, met hoe het was en hoe het werd.
 */
export async function zetLab(actor: CurrentUser, flag: string, wijziging: { fase?: LabFase; testers?: string[]; uit?: string[]; nieuw?: boolean }): Promise<LabInstelling> {
  vereisBeheerder(actor);
  vereisFlag(flag);
  const w = labWijziging.parse(wijziging);
  const genoemd = [...new Set([...(w.testers ?? []), ...(w.uit ?? [])])];
  if (genoemd.length) {
    const found = await db.select({ id: users.id }).from(users).where(inArray(users.id, genoemd));
    if (found.length !== genoemd.length) throw new AccessError(t("labs.onbekendeGebruiker"));
  }

  return db.transaction(async (tx) => {
    const raw = await opSlot(tx, actor.id);
    // Een bekende flag met een kapotte waarde telt als uit; schrijf hem dan niet terug.
    for (const f of LAB_FLAGS) if (f in raw && !labInstelling.safeParse(raw[f]).success) delete raw[f];
    const voor = (raw[flag] ? labInstelling.parse(raw[flag]) : undefined) ?? null;
    const na = pasLabAan(voor ?? undefined, w);
    // Niets veranderd (nog een keer Opslaan): geen regel in het beheerlog.
    if (voor && JSON.stringify(voor) === JSON.stringify(na)) return na;
    raw[flag] = na;
    await tx.update(appSettings).set({ value: raw, updatedBy: actor.id, updatedAt: new Date() }).where(eq(appSettings.key, KEY));
    await tx.insert(auditLog).values({ actorId: actor.id, action: "labs.aangepast", details: { flag, voor, na } });
    return na;
  });
}

/**
 * Een tester zet een functie voor zichzelf uit, of weer aan. Doet niets anders dan het eigen id in de lijst "uit"
 * zetten of eruit halen, met de rij op slot. Weer aanzetten mag alleen als je tester bent, de functie voor iedereen aan
 * staat of een nieuw account hem krijgt: zelf aanzetten kan niet (besluit 7). Ook deze keuze staat in het beheerlog,
 * zodat een beheerder ziet dat een functie niet bevalt.
 */
export async function zelfUitzetten(user: Pick<CurrentUser, "id" | "active">, flag: string, opts: { weerAan?: boolean } = {}): Promise<{ aan: boolean }> {
  if (!user.active) throw new AccessError();
  vereisFlag(flag);
  // Vers lezen (niet uit de cache van dit verzoek).
  const nieuw = LABS_BIJ_NIEUW.includes(flag) && (await leesNieuw(user.id));
  const nu = await leesLabs();
  const voorJou = (inst: LabsInstellingen) => labVoorJou(flag, user.id, inst, nieuw);
  // Zonder instelling valt er alleen voor een nieuw account iets uit te zetten.
  if (nu[flag] || voorJou(nu)) {
    await db.transaction(async (tx) => {
      const raw = await opSlot(tx, user.id);
      const inst = parseLabs({ [flag]: raw[flag] });
      const s = pasLabAan(inst[flag], {});
      const staatUit = s.uit.includes(user.id);
      if (staatUit !== Boolean(opts.weerAan) || (opts.weerAan && !voorJou(inst))) return;
      raw[flag] = { ...s, uit: opts.weerAan ? s.uit.filter((x) => x !== user.id) : [...s.uit, user.id] };
      await tx.update(appSettings).set({ value: raw, updatedAt: new Date() }).where(eq(appSettings.key, KEY));
      await tx.insert(auditLog).values({ actorId: user.id, action: "labs.zelf", details: { flag, aan: Boolean(opts.weerAan) } });
    });
  }
  const na = await leesLabs();
  const aan = labAan(flag, user.id, na, nieuw);
  if (opts.weerAan && !aan && !voorJou(na)) throw new AccessError(t("labs.nietZelfAan"));
  return { aan };
}

export interface LabOverzicht {
  flag: LabFlag;
  naam: string;
  uitleg: string;
  fase: LabFase;
  testers: { id: string; name: string }[];
  zelfUitgezet: { id: string; name: string }[];
  /** Krijgt een nieuw account hem meteen? Alleen bij functies waar dat kan. */
  nieuw?: boolean;
  /** Bij hoeveel actieve collega's (zonder testgebruikers) hij nu aan staat. */
  aantalAan: number;
}

/** Beheer: per flag de fase, de testers, wie hem zelf uitzette en bij hoeveel mensen hij aan staat. */
export async function labsOverzicht(actor: CurrentUser): Promise<LabOverzicht[]> {
  vereisBeheerder(actor);
  const [inst, nieuwen, mensen] = await Promise.all([
    leesLabs(),
    db.select({ key: appSettings.key }).from(appSettings).where(like(appSettings.key, "nieuw:%")).then((r) => new Set(r.map((x) => x.key))),
    db.select({ id: users.id, name: users.name, active: users.active, isTest: users.isTest }).from(users).orderBy(asc(users.name)),
  ]);
  const naam = new Map(mensen.map((m) => [m.id, m.name]));
  const wie = (ids: string[]) => ids.filter((i) => naam.has(i)).map((i) => ({ id: i, name: naam.get(i)! }));
  const echt = mensen.filter((m) => m.active && !m.isTest);
  return LAB_FLAGS.map((flag) => {
    const s = inst[flag];
    return {
      flag,
      naam: labNaam(flag),
      uitleg: labUitleg(flag),
      fase: s?.fase ?? "uit",
      testers: wie(s?.testers ?? []),
      zelfUitgezet: wie(s?.uit ?? []),
      ...(LABS_BIJ_NIEUW.includes(flag) ? { nieuw: labBijNieuw(flag, inst) } : {}),
      aantalAan: echt.filter((m) => labAan(flag, m.id, inst, nieuwen.has(nieuwSleutel(m.id)))).length,
    };
  });
}
