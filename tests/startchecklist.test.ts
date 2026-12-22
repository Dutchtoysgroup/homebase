import { describe, expect, it } from "vitest";
import { alsBestaandAccount } from "./bestaand-account";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { pages, pageVersions, users } from "@/db/schema";
import { upsertUserFromLogin, AccessError, type CurrentUser } from "@/lib/access";
import { myTasks } from "@/lib/databases";
import { readContent, writeContent } from "@/lib/api/content";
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
    // Een nieuw account krijgt de stappen als to-do's met een datum (besluit 40), en dus geen losse pagina.
    expect((await db.query.users.findFirst({ where: eq(users.id, liv.id) }))?.onboardingPageId).toBeNull();
    const stappen = (await myTasks(liv)).filter((x) => x.kind === "todo");
    expect(stappen.map((x) => x.title).sort()).toEqual(["Box instellen", "Buddy ontmoeten"]);
    expect(stappen.every((x) => x.day)).toBe(true);
    expect(await giveOnboardingToEveryone(admin)).toBeGreaterThanOrEqual(0);
    expect((await myTasks(liv)).filter((x) => x.kind === "todo")).toHaveLength(2);

    // Wie al stage liep (zonder checklist), krijgt hem via beheer.
    const sam = cu(await upsertUserFromLogin({ entraOid: null, email: `o-sam-${stamp}@test.local`, name: "Sam" }));
    await alsBestaandAccount(sam.id);
    expect((await db.query.users.findFirst({ where: eq(users.id, sam.id) }))?.onboardingPageId).toBeNull();
    expect(await giveOnboardingToEveryone(admin)).toBeGreaterThanOrEqual(1);
    const samPagina = (await db.query.users.findFirst({ where: eq(users.id, sam.id) }))?.onboardingPageId;
    expect(samPagina).toBeTruthy();
    const md = ((await readContent(sam, samPagina!)) as { markdown: string }).markdown;
    expect(md).toContain("Box instellen");
    expect(md).toMatch(/\[ \]/);

    // Uit = nieuwe stagiairs krijgen niets.
    await setOnboarding(admin, { ...(await getOnboarding()), enabled: false });
    const nina = cu(await upsertUserFromLogin({ entraOid: null, email: `o-nina-${stamp}@test.local`, name: "Nina", onboarding: true }));
    expect((await db.query.users.findFirst({ where: eq(users.id, nina.id) }))?.onboardingPageId).toBeNull();
    expect(await myTasks(nina)).toEqual([]);
    // Ruimer dan de standaard 5 s: "aan iedereen geven" loopt over alle gebruikers in de gedeelde testdatabase.
  }, 60_000);

  it("vult een checklist die wel is aangemaakt maar nooit gevuld, bij de volgende keer inloggen", async () => {
    const admin = cu(await upsertUserFromLogin({ entraOid: null, email: `o-admin2-${stamp}@test.local`, name: "Beheer", isAdmin: true }));
    await setOnboarding(admin, { enabled: true, title: "Je eerste weken", intro: "Succes!", items: ["Box instellen", "Buddy ontmoeten"] });
    // Accounts van vóór de neutrale start: die krijgen (en houden) de pagina.
    const login = async (who: string) => {
      const inlog = { entraOid: null, email: `o-${who}-${stamp}@test.local`, name: who };
      if (!(await db.query.users.findFirst({ where: eq(users.email, inlog.email) }))) await alsBestaandAccount((await upsertUserFromLogin(inlog)).id);
      return upsertUserFromLogin({ ...inlog, onboarding: true });
    };
    const pageOf = async (id: string) => (await db.query.users.findFirst({ where: eq(users.id, id) }))!.onboardingPageId!;
    const markdown = async (u: CurrentUser, pageId: string) => ((await readContent(u, pageId)) as { markdown: string }).markdown;

    // Zoals in productie: pagina gemaakt en gekoppeld, maar het vullen mislukte (doc leeg, geen versies).
    const ricardo = cu(await login("ricardo"));
    const leeg = await pageOf(ricardo.id);
    await db.update(pages).set({ doc: null, searchText: "" }).where(eq(pages.id, leeg));
    await db.delete(pageVersions).where(eq(pageVersions.pageId, leeg));
    expect((await markdown(ricardo, leeg)).trim()).toBe("");

    await login("ricardo");
    expect(await pageOf(ricardo.id)).toBe(leeg); // dezelfde pagina, geen tweede
    expect(await markdown(ricardo, leeg)).toContain("Buddy ontmoeten");

    // Wie zijn gevulde checklist zelf aanpast en leegmaakt, krijgt hem niet terug.
    const eva = cu(await login("eva"));
    const evaPage = await pageOf(eva.id);
    await writeContent(eva, evaPage, { markdown: "- [x] Box instellen", mode: "replace" });
    await writeContent(eva, evaPage, { markdown: "", mode: "replace" });
    await login("eva");
    expect((await markdown(eva, evaPage)).trim()).toBe("");

    // Een checklist in de prullenbak blijft daar.
    const tom = cu(await login("tom"));
    const tomPage = await pageOf(tom.id);
    await db.update(pages).set({ doc: null, searchText: "", deletedAt: new Date() }).where(eq(pages.id, tomPage));
    await login("tom");
    expect((await db.query.pages.findFirst({ where: eq(pages.id, tomPage) }))?.doc).toBeNull();
  });
});
