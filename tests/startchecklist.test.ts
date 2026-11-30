import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { upsertUserFromLogin, AccessError, type CurrentUser } from "@/lib/access";
import { readContent } from "@/lib/api/content";
import { getOnboarding, giveOnboardingToEveryone, setOnboarding } from "@/lib/onboarding";

const stamp = Date.now();
const cu = (u: { id: string; isAdmin: boolean; active: boolean; name: string; email: string }): CurrentUser => ({ id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email });

describe("startchecklist", () => {
  it("nieuwe stagiairs krijgen hem bij inloggen, één keer, met de stappen van beheer", async () => {
    const admin = cu(await upsertUserFromLogin({ entraOid: null, email: `o-admin-${stamp}@test.local`, name: "Beheer", isAdmin: true }));
    await setOnboarding(admin, { enabled: true, title: "Welkom bij EXIT", intro: "Succes!", items: ["Box instellen", "Buddy ontmoeten"] });
    await expect(setOnboarding({ ...admin, isAdmin: false }, await getOnboarding())).rejects.toBeInstanceOf(AccessError);

    const liv = cu(await upsertUserFromLogin({ entraOid: null, email: `o-liv-${stamp}@test.local`, name: "Liv", onboarding: true }));
    await upsertUserFromLogin({ entraOid: null, email: `o-liv-${stamp}@test.local`, name: "Liv", onboarding: true });
    const row = await db.query.users.findFirst({ where: eq(users.id, liv.id) });
    expect(row?.onboardingPageId).toBeTruthy();
    const md = ((await readContent(liv, row!.onboardingPageId!)) as { markdown: string }).markdown;
    expect(md).toContain("Box instellen");
    expect(md).toMatch(/\[ \]/);

    // Wie al stage liep (zonder checklist), krijgt hem via beheer.
    const sam = cu(await upsertUserFromLogin({ entraOid: null, email: `o-sam-${stamp}@test.local`, name: "Sam" }));
    expect((await db.query.users.findFirst({ where: eq(users.id, sam.id) }))?.onboardingPageId).toBeNull();
    expect(await giveOnboardingToEveryone(admin)).toBeGreaterThanOrEqual(1);
    expect((await db.query.users.findFirst({ where: eq(users.id, sam.id) }))?.onboardingPageId).toBeTruthy();

    // Uit = nieuwe stagiairs krijgen niets.
    await setOnboarding(admin, { ...(await getOnboarding()), enabled: false });
    const nina = cu(await upsertUserFromLogin({ entraOid: null, email: `o-nina-${stamp}@test.local`, name: "Nina", onboarding: true }));
    expect((await db.query.users.findFirst({ where: eq(users.id, nina.id) }))?.onboardingPageId).toBeNull();
  });
});
