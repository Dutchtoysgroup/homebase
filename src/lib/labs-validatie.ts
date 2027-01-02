// Only server callers parse stored settings and administrator input. Keep the
// schemas out of the Labs context used by every page in the browser.
import { z } from "zod";
import { LAB_FLAGS, LAB_FASES, type LabFlag } from "./labs-model";

const ids = z
  .array(z.uuid())
  .max(500)
  .default([])
  .transform((a) => [...new Set(a)]);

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

/** Invoer voor een beheerder: alleen wat meegegeven wordt, verandert. */
export const labWijziging = z.object({
  fase: z.enum(LAB_FASES).optional(),
  testers: z.array(z.uuid()).max(500).optional(),
  uit: z.array(z.uuid()).max(500).optional(),
  nieuw: z.boolean().optional(),
});
export type LabWijziging = z.infer<typeof labWijziging>;
