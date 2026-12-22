import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { appSettings, auditLog, pages, pageVersions, users } from "@/db/schema";
import { AccessError, ensurePrivateSpace, type CurrentUser } from "./access";
import { nieuwAccount, wijzigNieuw } from "./nieuw-account";
import { leesRegel, verdeelStappen } from "./startpakket-model";

/**
 * Startchecklist voor nieuwe collega's. Een nieuw account krijgt de stappen als to-do's met een datum in de eerste
 * week (besluit 40, NC-4): ze staan dus gewoon in Mijn werk, op de dag dat je ze doet. Wie al een account had, houdt
 * (of krijgt via beheer) de pagina met vinkjes in zijn privé-ruimte. Beheerders passen de stappen aan in Beheer, kunnen
 * hem uitzetten, en kunnen hem ook geven aan wie hem nog niet heeft.
 */

export const DEFAULT_ONBOARDING = {
  enabled: true,
  title: "Je eerste weken bij EXIT",
  intro: "Vink af wat je gedaan hebt. Vragen? Stel ze aan je begeleider of in het team.",
  items: [
    "Kennismaken met je begeleider en je buddy",
    "Inloggen in Box, Canva en Adobe",
    "Het personeelshandboek lezen",
    "Je werkplek in Homebase verkennen: Mijn werk, Borden en Notities",
    "Je eerste weekplanning maken in Mijn werk",
    "Een rondleiding door het magazijn en de showroom",
    "Na een week: terugblik met je begeleider",
  ],
};

export const onboardingSchema = z.object({
  enabled: z.boolean(),
  title: z.string().trim().min(1).max(120),
  intro: z.string().trim().max(500),
  items: z.array(z.string().trim().min(1).max(200)).max(40),
});
export type Onboarding = z.infer<typeof onboardingSchema>;

export async function getOnboarding(): Promise<Onboarding> {
  const [row] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, "onboarding"));
  const parsed = onboardingSchema.safeParse(row?.value);
  return parsed.success ? parsed.data : DEFAULT_ONBOARDING;
}

export async function setOnboarding(admin: CurrentUser, input: unknown) {
  if (!admin.isAdmin) throw new AccessError("Alleen beheerders passen de startchecklist aan.");
  const value = onboardingSchema.parse(input);
  await db
    .insert(appSettings)
    .values({ key: "onboarding", value, updatedBy: admin.id })
    .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedBy: admin.id, updatedAt: new Date() } });
  await db.insert(auditLog).values({ actorId: admin.id, action: "startchecklist.aangepast" });
  return value;
}

const markdownOf = (o: Onboarding) => [o.intro, "", ...o.items.map((i) => `- [ ] ${leesRegel(i.replace(/\n/g, " ")).tekst}`)].join("\n");

/**
 * De checklist geven als iemand hem nog niet heeft (en hij aan staat). Een nieuw account krijgt de stappen als to-do's
 * (null, er is dan geen pagina); een account van daarvoor de pagina, en die komt terug.
 */
export async function ensureOnboarding(user: CurrentUser, opts: { force?: boolean } = {}): Promise<{ id: string } | null> {
  const me = await db.query.users.findFirst({ where: eq(users.id, user.id), columns: { onboardingPageId: true, active: true } });
  if (!me?.active) return null;
  const o = await getOnboarding();
  if (!o.enabled && !opts.force) return null;
  if (!o.items.length) return null;
  if (me.onboardingPageId) return refillIfNeverFilled(user, me.onboardingPageId, o);
  if (await nieuwAccount(user.id)) {
    await geefStartstappen(user, o);
    return null;
  }
  // Eerst claimen, zodat twee keer tegelijk inloggen geen twee pagina's geeft.
  const space = await ensurePrivateSpace(user);
  const [page] = await db.insert(pages).values({ spaceId: space.id, title: o.title, icon: "✅", createdBy: user.id, updatedBy: user.id, position: -1 }).returning({ id: pages.id });
  const claimed = await db.update(users).set({ onboardingPageId: page.id }).where(and(eq(users.id, user.id), isNull(users.onboardingPageId))).returning({ id: users.id });
  if (!claimed.length) {
    await db.delete(pages).where(eq(pages.id, page.id));
    return null;
  }
  const { writeContent } = await import("./api/content");
  await writeContent(user, page.id, { markdown: markdownOf(o), mode: "replace" });
  return page;
}

/** De stappen als to-do's, precies één keer per nieuw account. Geeft terug of ze er nu bij kwamen. */
async function geefStartstappen(user: CurrentUser, o: Onboarding): Promise<boolean> {
  if (!(await wijzigNieuw(user.id, (n) => (n.checklist ? null : { ...n, checklist: true })))) return false;
  await (await import("./startpakket")).maakStappen(user, verdeelStappen(o.items));
  return true;
}

/**
 * Herstel voor een checklist die wel is aangemaakt maar nooit gevuld (in 1.22.0 en 1.23.0 faalde het vullen op de
 * server, terwijl de pagina al aan de gebruiker hing). Alleen als de pagina leeg is én nooit tekst heeft gehad: een
 * versie wordt pas bewaard zodra een pagina tekst had, dus wie zijn checklist zelf heeft leeggemaakt, heeft er een en
 * krijgt hem niet terug.
 */
async function refillIfNeverFilled(user: CurrentUser, pageId: string, o: Onboarding): Promise<{ id: string } | null> {
  const [page] = await db.select({ searchText: pages.searchText, deletedAt: pages.deletedAt }).from(pages).where(eq(pages.id, pageId));
  if (!page || page.deletedAt || page.searchText.trim()) return null;
  const [version] = await db.select({ id: pageVersions.id }).from(pageVersions).where(eq(pageVersions.pageId, pageId)).limit(1);
  if (version) return null;
  const { readContent, writeContent } = await import("./api/content");
  const current = await readContent(user, pageId, "blocks");
  if (current.format !== "blocks" || current.blocks.length > 1) return null; // bv. alleen een afbeelding: niet aankomen
  await writeContent(user, pageId, { markdown: markdownOf(o), mode: "replace" });
  return { id: pageId };
}

/** Beheer: iedereen die actief is en de checklist nog niet heeft, krijgt hem nu. */
export async function giveOnboardingToEveryone(admin: CurrentUser): Promise<number> {
  if (!admin.isAdmin) throw new AccessError("Alleen beheerders kunnen dit.");
  const todo = await db.select({ id: users.id, name: users.name, email: users.email, isAdmin: users.isAdmin, active: users.active }).from(users).where(and(eq(users.active, true), isNull(users.onboardingPageId)));
  let n = 0;
  const o = await getOnboarding();
  for (const u of todo) if ((await nieuwAccount(u.id)) ? o.items.length > 0 && (await geefStartstappen(u, o)) : await ensureOnboarding(u, { force: true })) n++;
  await db.insert(auditLog).values({ actorId: admin.id, action: "startchecklist.uitgedeeld" });
  return n;
}
