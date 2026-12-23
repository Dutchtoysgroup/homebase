import { beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { pages, users } from "@/db/schema";
import { createPage, getSidebar, recentPages, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { parseLine } from "@/lib/invoer-model";
import { GIDS_HOE, MONDAY_WOORDEN, RONDLEIDING, t } from "@/lib/teksten";
import { alsBestaandAccount } from "./bestaand-account";

/** Wat een nieuwe collega ziet: Recent begint leeg, en de uitleg klopt met wat hij voor zich heeft. */

let ik: CurrentUser;
vi.mock("@/lib/session", () => ({ requireUser: async () => ik, requireRealUser: async () => ik }));
vi.mock("@/auth", () => ({ signIn: vi.fn(), signOut: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));

const account = async (naam: string): Promise<CurrentUser> => {
  const u = await upsertUserFromLogin({ entraOid: null, email: `collega-${naam}-${Date.now()}@test.local`, name: naam });
  return { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
};
const recent = async (u: CurrentUser) => (await recentPages(await getSidebar(u))).map((p) => p.title);

describe("Recent bij een nieuw account", () => {
  beforeAll(async () => { ik = await account("Nora"); });

  it("wat Homebase klaarzette, staat er pas als je het zelf opende; je eigen pagina meteen", async () => {
    expect(await recent(ik)).toEqual([]);
    const { privateSpace } = await getSidebar(ik);
    await createPage(ik, { spaceId: privateSpace!.space.id, title: "Mijn plan" });
    expect(await recent(ik)).toEqual(["Mijn plan"]);
    const notities = (await db.select({ id: users.notesPageId }).from(users).where(eq(users.id, ik.id)))[0]!.id!;
    expect((await db.select({ title: pages.title }).from(pages).where(eq(pages.id, notities)))[0]!.title).toBe("Notities");
    const { markPageOpenedAction } = await import("@/app/actions");
    await markPageOpenedAction(notities);
    expect((await recent(ik)).sort()).toEqual(["Mijn plan", "Notities"]);
  });

  it("bestaande accounts merken niets", async () => {
    const oud = await account("Oscar");
    await alsBestaandAccount(oud.id);
    expect(await recent(oud)).toEqual(["Notities"]);
  });
});

describe("de uitleg voor een nieuwe collega", () => {
  it("het voorbeeld in Mijn werk heeft een dag die ook echt herkend wordt", () => {
    const voorbeeld = t("mijnWerk.voorbeeld").replace(/^.*bijv\. /, "");
    expect(parseLine(voorbeeld, { vandaag: "2026-12-23" }).dag).toBe("2026-12-24");
  });

  it("op een touchscherm noemt de uitleg geen toetsen", () => {
    const toets = /Ctrl|⌘|Shift|Esc\b/;
    const teksten = [...GIDS_HOE.map((h) => h.touch ?? h.antwoord), ...MONDAY_WOORDEN.map((w) => w.waarTouch ?? w.waar), ...RONDLEIDING.map((s) => s.touch ?? s.tekst), t("updates.hintTouch"), t("updates.geenAfbeeldingTouch"), t("actie2.menuUitlegTouch")];
    expect(teksten.filter((x) => toets.test(x))).toEqual([]);
  });

  it("Ctrl+K is zoeken en doen, en Snel vastleggen en de app komen langs", () => {
    const zoeken = RONDLEIDING.find((s) => s.doel === "zoeken")!;
    expect(zoeken.tekst).toMatch(/Ctrl\+K.*doet ook/);
    expect(zoeken.tekst).toContain("Snel vastleggen");
    expect(RONDLEIDING.some((s) => s.doel === "app" && /Windows en Mac/.test(s.tekst))).toBe(true);
  });

  it("een team heet een team, geen ruimte", () => {
    expect(JSON.stringify([MONDAY_WOORDEN, GIDS_HOE, RONDLEIDING])).not.toMatch(/\b[Rr]uimtes?\b/);
  });
});
