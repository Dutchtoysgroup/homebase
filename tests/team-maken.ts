import { createSharedSpace as echt } from "@/lib/spaces";
import type { CurrentUser } from "@/lib/access";

/**
 * Een team klaarzetten voor een test, met deze persoon als lid met volledige toegang. Teams maken mag alleen een
 * beheerder (besluit 21; getest in tests/team-verzoek.test.ts); hoe het team ontstond, doet er in de meeste tests
 * niet toe.
 */
export const createSharedSpace = (lid: CurrentUser, naam: string) => echt({ ...lid, isAdmin: true }, naam);
