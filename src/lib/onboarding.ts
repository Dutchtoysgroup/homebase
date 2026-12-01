import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { appSettings, auditLog, pages, users } from "@/db/schema";
import { AccessError, ensurePrivateSpace, type CurrentUser } from "./access";

/**
 * Startchecklist voor nieuwe stagiairs: bij de eerste keer inloggen krijgt iedereen in zijn privé-ruimte een pagina
 * met afvinkbare stappen. Beheerders passen de titel en de stappen aan in Beheer, kunnen hem uitzetten, en kunnen
 * hem ook geven aan wie hem nog niet heeft.
 */

export const DEFAULT_ONBOARDING = {
  enabled: true,
  title: "Je eerste weken bij EXIT",
  intro: "Vink af wat je gedaan hebt. Vragen? Stel ze aan je begeleider of in de teamruimte.",
  items: [
    "Kennismaken met je begeleider en je buddy",
    "Inloggen in Box, Monday, Canva en Adobe",
    "Het personeelshandboek lezen",
    "Je werkplek in Homebase verkennen: Notities & taken en Overzicht",
    "Je eerste weekplanning maken in Notities & taken",
    "Een rondleiding door het magazijn en de showroom",
    "Je stagedoelen opschrijven en bespreken",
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

const markdownOf = (o: Onboarding) => [o.intro, "", ...o.items.map((i) => `- [ ] ${i.replace(/\n/g, " ")}`)].join("\n");

/** De checklist geven als iemand hem nog niet heeft (en hij aan staat). Geeft de pagina terug, of null. */
export async function ensureOnboarding(user: CurrentUser, opts: { force?: boolean } = {}): Promise<{ id: string } | null> {
  const me = await db.query.users.findFirst({ where: eq(users.id, user.id), columns: { onboardingPageId: true, active: true } });
  if (!me?.active || me.onboardingPageId) return null;
  const o = await getOnboarding();
  if (!o.enabled && !opts.force) return null;
  if (!o.items.length) return null;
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

/** Beheer: iedereen die actief is en de checklist nog niet heeft, krijgt hem nu. */
export async function giveOnboardingToEveryone(admin: CurrentUser): Promise<number> {
  if (!admin.isAdmin) throw new AccessError("Alleen beheerders kunnen dit.");
  const todo = await db.select({ id: users.id, name: users.name, email: users.email, isAdmin: users.isAdmin, active: users.active }).from(users).where(and(eq(users.active, true), isNull(users.onboardingPageId)));
  let n = 0;
  for (const u of todo) if (await ensureOnboarding(u, { force: true })) n++;
  await db.insert(auditLog).values({ actorId: admin.id, action: "startchecklist.uitgedeeld" });
  return n;
}
