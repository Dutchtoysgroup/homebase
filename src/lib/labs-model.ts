import { z } from "zod";
import { t, type TekstKey } from "./teksten";

/**
 * Homebase Labs (docs/ux-visie.md, hoofdstuk 5): nieuwe functies eerst bij een paar testers. Puur (geen database),
 * zodat het te testen is en ook in de browser kan draaien.
 *
 * De instellingen staan onder één sleutel `labs` in `app_settings`:
 *
 *   { "inbox-naar-nul": { "fase": "testers", "testers": ["<id>"], "uit": [] } }
 *
 * Een nieuwe flag: zet hem in LABS (met een naam en één zin uitleg in teksten.ts). Meer is niet nodig; zonder
 * instelling staat hij uit. Een flag schrijft alleen in bestaande vormen, zodat uitzetten altijd veilig is.
 */
export const LABS = {
  "inbox-naar-nul": { naam: "labs.inboxNaarNul.naam", uitleg: "labs.inboxNaarNul.uitleg" },
  "alleen-notities": { naam: "labs.alleenNotities.naam", uitleg: "labs.alleenNotities.uitleg" },
  "zijbalk-per-team": { naam: "labs.zijbalkPerTeam.naam", uitleg: "labs.zijbalkPerTeam.uitleg" },
  dagstart: { naam: "labs.dagstart.naam", uitleg: "labs.dagstart.uitleg" },
  "een-regel": { naam: "labs.eenRegel.naam", uitleg: "labs.eenRegel.uitleg" },
  "mobiel-duim": { naam: "labs.mobielDuim.naam", uitleg: "labs.mobielDuim.uitleg" },
  "slim-verwijzen": { naam: "labs.slimVerwijzen.naam", uitleg: "labs.slimVerwijzen.uitleg" },
  "bord-venster": { naam: "labs.bordVenster.naam", uitleg: "labs.bordVenster.uitleg" },
  "lijsten-delen": { naam: "labs.lijstenDelen.naam", uitleg: "labs.lijstenDelen.uitleg" },
  sjablonen: { naam: "labs.sjablonen.naam", uitleg: "labs.sjablonen.uitleg" },
} as const satisfies Record<string, { naam: TekstKey; uitleg: TekstKey }>;

export type LabFlag = keyof typeof LABS;
export const LAB_FLAGS = Object.keys(LABS) as [LabFlag, ...LabFlag[]];

/** uit = niemand, testers = alleen wie in `testers` staat, iedereen = iedereen behalve wie in `uit` staat. */
export const LAB_FASES = ["uit", "testers", "iedereen"] as const;
export type LabFase = (typeof LAB_FASES)[number];

export const isLabFlag = (v: unknown): v is LabFlag => typeof v === "string" && Object.hasOwn(LABS, v);

export const labNaam = (flag: LabFlag) => t(LABS[flag].naam);
export const labUitleg = (flag: LabFlag) => t(LABS[flag].uitleg);
export const faseNaam = (fase: LabFase) => t(`labs.fase.${fase}` as const);

const ids = z
  .array(z.uuid())
  .max(500)
  .default([])
  .transform((a) => [...new Set(a)]);

/** Functies die een nieuw account meteen krijgt (wie nog niets gewend is, heeft niets aan de oude indeling; besluit 33). */
export const LABS_BIJ_NIEUW: readonly LabFlag[] = ["zijbalk-per-team"];

/** `nieuw`: krijgt een nieuw account hem meteen? Telt alleen bij LABS_BIJ_NIEUW en staat daar aan tot een beheerder hem uitzet. */
export const labInstelling = z.object({ fase: z.enum(LAB_FASES), testers: ids, uit: ids, nieuw: z.boolean().optional() });
export type LabInstelling = z.infer<typeof labInstelling>;

/** De gelezen instellingen: alleen bekende flags. Een bekende flag zonder instelling staat uit. */
export type LabsInstellingen = Partial<Record<LabFlag, LabInstelling>>;

const labsSchema = z.object(Object.fromEntries(LAB_FLAGS.map((f) => [f, labInstelling.optional()])) as Record<LabFlag, z.ZodOptional<typeof labInstelling>>);

/**
 * Leest de jsonb uit `app_settings`. Sleutels die de code niet kent, vallen weg (een oudere versie van de app leest
 * zo gewoon wat een nieuwere schreef). Klopt de waarde niet, dan staat alles uit.
 */
export function parseLabs(raw: unknown): LabsInstellingen {
  const parsed = labsSchema.safeParse(raw);
  if (!parsed.success) return {};
  const out: LabsInstellingen = {};
  for (const f of LAB_FLAGS) if (parsed.data[f]) out[f] = parsed.data[f];
  return out;
}

/** Krijgt een nieuw account deze functie meteen? */
export const labBijNieuw = (flag: LabFlag, instellingen: LabsInstellingen): boolean =>
  LABS_BIJ_NIEUW.includes(flag) && instellingen[flag]?.nieuw !== false;

/**
 * Staat `flag` aan voor deze gebruiker? Onbekende flags en flags zonder instelling staan uit. `nieuw`: dit is een nieuw
 * account (er is een regel `nieuw:<id>`, zie nieuw-account.ts); dat telt alleen voor LABS_BIJ_NIEUW.
 */
export function labAan(flag: string, gebruikerId: string, instellingen: LabsInstellingen, nieuw = false): boolean {
  if (!isLabFlag(flag) || instellingen[flag]?.uit.includes(gebruikerId)) return false;
  return labVoorJou(flag, gebruikerId, instellingen, nieuw);
}

/** Alle flags die voor deze gebruiker aan staan, in de vaste volgorde van LABS. */
export function labsAan(gebruikerId: string, instellingen: LabsInstellingen, nieuw = false): LabFlag[] {
  return LAB_FLAGS.filter((f) => labAan(f, gebruikerId, instellingen, nieuw));
}

/**
 * Zou de flag aan staan als deze gebruiker hem niet zelf had uitgezet? Dat bepaalt of "Weer aanzetten" mag: je kunt
 * jezelf nooit in iets zetten waar je niet voor gekozen bent.
 */
export function labVoorJou(flag: LabFlag, gebruikerId: string, instellingen: LabsInstellingen, nieuw = false): boolean {
  if (nieuw && labBijNieuw(flag, instellingen)) return true;
  return instellingen[flag]?.fase === "iedereen" || isLabTester(flag, gebruikerId, instellingen);
}

/** Ben je tester van deze functie? Alleen dan staat het label Labs erbij: heeft iedereen hem, dan is het geen test meer. */
export function isLabTester(flag: LabFlag, gebruikerId: string, instellingen: LabsInstellingen): boolean {
  const s = instellingen[flag];
  return s?.fase === "testers" && s.testers.includes(gebruikerId);
}

export interface MijnLab {
  flag: LabFlag;
  naam: string;
  uitleg: string;
  /** Staat nu aan. */
  aan: boolean;
  /** Je hebt hem zelf uitgezet (en mag hem weer aanzetten). */
  zelfUitgezet: boolean;
}

/** Wat een gebruiker in Instellingen ziet: alles wat voor hem aan staat of wat hij zelf heeft uitgezet. */
export function mijnLabs(gebruikerId: string, instellingen: LabsInstellingen, nieuw = false): MijnLab[] {
  return LAB_FLAGS.filter((f) => labVoorJou(f, gebruikerId, instellingen, nieuw)).map((f) => ({
    flag: f,
    naam: labNaam(f),
    uitleg: labUitleg(f),
    aan: labAan(f, gebruikerId, instellingen, nieuw),
    zelfUitgezet: Boolean(instellingen[f]?.uit.includes(gebruikerId)),
  }));
}

/** Invoer voor een beheerder: alleen wat meegegeven wordt, verandert. */
export const labWijziging = z.object({
  fase: z.enum(LAB_FASES).optional(),
  testers: z.array(z.uuid()).max(500).optional(),
  uit: z.array(z.uuid()).max(500).optional(),
  nieuw: z.boolean().optional(),
});
export type LabWijziging = z.infer<typeof labWijziging>;

/** De nieuwe instelling van één flag na een wijziging door een beheerder. */
export function pasLabAan(huidig: LabInstelling | undefined, w: LabWijziging): LabInstelling {
  const basis: LabInstelling = huidig ?? { fase: "uit", testers: [], uit: [] };
  const nieuw = w.nieuw ?? basis.nieuw;
  return {
    ...(nieuw === undefined ? {} : { nieuw }),
    fase: w.fase ?? basis.fase,
    testers: w.testers ? [...new Set(w.testers)] : basis.testers,
    uit: w.uit ? [...new Set(w.uit)] : basis.uit,
  };
}

// --- "Je doet mee aan Labs: …" (hoofdstuk 5): per functie één keer, onthouden op dit apparaat ----------------------

export const LABS_GEZIEN_COOKIE = "hb-labs-gezien";
/** De voorganger, alleen voor de Inbox: wie de regel daar al zag, krijgt hem niet nog eens. */
export const LABS_INBOX_GEZIEN_COOKIE = "hb-labs-inbox-gezien";

export function leesLabsGezien(waarde: string | undefined, inboxGezien = false): LabFlag[] {
  const uit = new Set((waarde ?? "").split(".").filter(isLabFlag));
  if (inboxGezien) uit.add("inbox-naar-nul");
  return [...uit];
}
export const schrijfLabsGezien = (gezien: Iterable<LabFlag>) => [...new Set(gezien)].join(".");
