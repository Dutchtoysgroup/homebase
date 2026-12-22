import "server-only";
import { cache } from "react";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { appSettings, auditLog, users } from "@/db/schema";
import { AccessError, type CurrentUser } from "./access";
import { t } from "./teksten";
import {
  LAB_FLAGS,
  isLabFlag,
  labAan,
  labInstelling,
  labNaam,
  labUitleg,
  labVoorJou,
  labWijziging,
  labsAan,
  mijnLabs,
  parseLabs,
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

/** Welke Labs-functies staan aan voor deze gebruiker? */
export async function labsVoor(user: Pick<CurrentUser, "id">): Promise<Set<LabFlag>> {
  return new Set(labsAan(user.id, await labsInstellingen()));
}

/** Staat deze ene functie aan voor deze gebruiker? */
export async function labVoor(user: Pick<CurrentUser, "id">, flag: LabFlag): Promise<boolean> {
  return labAan(flag, user.id, await labsInstellingen());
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
  return mijnLabs(user.id, await labsInstellingen());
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
export async function zetLab(actor: CurrentUser, flag: string, wijziging: { fase?: LabFase; testers?: string[]; uit?: string[] }): Promise<LabInstelling> {
  vereisBeheerder(actor);
  vereisFlag(flag);
  const w = labWijziging.parse(wijziging);
  const genoemd = [...new Set([...(w.testers ?? []), ...(w.uit ?? [])])];
  if (genoemd.length) {
    const found = await db.select({ id: users.id }).from(users).where(inArray(users.id, genoemd));
    if (found.length !== genoemd.length) throw new AccessError(t("labs.onbekendeGebruiker"));
  }

  return db.transaction(async (tx) => {
    // De rij vastzetten, zodat een tester die tegelijk "Voor mij uitzetten" klikt niet verloren gaat.
    await tx.insert(appSettings).values({ key: KEY, value: {}, updatedBy: actor.id }).onConflictDoNothing();
    const [row] = await tx.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, KEY)).for("update");
    const raw: Record<string, unknown> = isObject(row?.value) ? { ...row.value } : {};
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
 * zetten of eruit halen, in één SQL-update op de jsonb (geen botsing als twee mensen tegelijk klikken). Weer aanzetten
 * mag alleen als je tester bent of de functie voor iedereen aan staat: zelf aanzetten kan niet (besluit 7).
 */
export async function zelfUitzetten(user: Pick<CurrentUser, "id" | "active">, flag: string, opts: { weerAan?: boolean } = {}): Promise<{ aan: boolean }> {
  if (!user.active) throw new AccessError();
  vereisFlag(flag);
  const id = sql`to_jsonb(${user.id}::text)`;
  const uit = sql`coalesce(${appSettings.value} -> ${flag}::text -> 'uit', '[]'::jsonb)`;
  const pad = sql`array[${flag}::text, 'uit']`;
  const fase = sql`${appSettings.value} -> ${flag}::text ->> 'fase'`;
  const isTester = sql`coalesce(${appSettings.value} -> ${flag}::text -> 'testers', '[]'::jsonb) @> jsonb_build_array(${id})`;
  if (opts.weerAan) {
    await db
      .update(appSettings)
      .set({
        value: sql`jsonb_set(${appSettings.value}, ${pad}, coalesce((select jsonb_agg(e) from jsonb_array_elements(${uit}) e where e <> ${id}), '[]'::jsonb))`,
        updatedAt: new Date(),
      })
      .where(and(eq(appSettings.key, KEY), sql`${uit} @> jsonb_build_array(${id})`, sql`(${fase} = 'iedereen' or (${fase} = 'testers' and ${isTester}))`));
  } else {
    await db
      .update(appSettings)
      .set({ value: sql`jsonb_set(${appSettings.value}, ${pad}, ${uit} || jsonb_build_array(${id}))`, updatedAt: new Date() })
      .where(and(eq(appSettings.key, KEY), sql`jsonb_typeof(${appSettings.value} -> ${flag}::text) = 'object'`, sql`not (${uit} @> jsonb_build_array(${id}))`));
  }
  // Vers lezen (niet uit de cache van dit verzoek).
  const nu = await leesLabs();
  const aan = labAan(flag, user.id, nu);
  if (opts.weerAan && !aan && !labVoorJou(flag, user.id, nu)) throw new AccessError(t("labs.nietZelfAan"));
  return { aan };
}

export interface LabOverzicht {
  flag: LabFlag;
  naam: string;
  uitleg: string;
  fase: LabFase;
  testers: { id: string; name: string }[];
  zelfUitgezet: { id: string; name: string }[];
  /** Bij hoeveel actieve collega's (zonder testgebruikers) hij nu aan staat. */
  aantalAan: number;
}

/** Beheer: per flag de fase, de testers, wie hem zelf uitzette en bij hoeveel mensen hij aan staat. */
export async function labsOverzicht(actor: CurrentUser): Promise<LabOverzicht[]> {
  vereisBeheerder(actor);
  const [inst, mensen] = await Promise.all([
    leesLabs(),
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
      aantalAan: echt.filter((m) => labAan(flag, m.id, inst)).length,
    };
  });
}
