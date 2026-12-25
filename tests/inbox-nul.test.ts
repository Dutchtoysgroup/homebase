import { beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { getDayPlan } from "@/lib/day-plan";
import { db } from "@/db";
import { notifications } from "@/db/schema";
import { ensurePrivateSpace, sharePage, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { createDatabase, createRow, getDatabase, updateRow } from "@/lib/databases";
import { addComment } from "@/lib/comments";
import { pages } from "@/db/schema";
import { listNotifications, notify, unreadCount, unreadPerTab } from "@/lib/notifications";
import { runNotificationMails } from "@/lib/notification-mail";
import { zetLab } from "@/lib/labs";
import { haalInbox, handelAf, herstel, pakOp, regelStand, vandaagInMijnWerk, wisselMijnDag, zetOpLater, zetPersonenTerug, zetTerugVanLater } from "@/lib/inbox-nul";
import { runTool } from "@/lib/api/tools";

/** Inbox naar nul (Labs): afhandelen, later en terugkomen, "Ik pak het op", de API en de flag. */

let current: CurrentUser;
vi.mock("@/lib/session", () => ({ requireUser: async () => current, requireRealUser: async () => current }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));

const stamp = Date.now();
const cu = async (name: string, isAdmin = false): Promise<CurrentUser> => {
  const u = await upsertUserFromLogin({ entraOid: null, email: `inul-${name}-${stamp}@test.local`, name: `${name} ${stamp}`, isAdmin });
  return { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
};
let ann: CurrentUser, bob: CurrentUser, nikita: CurrentUser, board: string, zomer: string, budget: string, losse: string, eigenaar: string;

const UUR = 3600_000;
const over = (ms: number) => new Date(Date.now() + ms);
const personen = async (id: string) => ((await db.select({ props: pages.props }).from(pages).where(eq(pages.id, id)))[0].props as Record<string, unknown> | null)?.[eigenaar] ?? [];
const d = (n: { details: unknown }) => (n.details ?? {}) as Record<string, unknown>;
const meldingen = (user: CurrentUser, pageId: string) =>
  db.select().from(notifications).where(eq(notifications.userId, user.id)).then((r) => r.filter((n) => n.pageId === pageId));
const meld = (wie: CurrentUser[], pageId: string, kind: "comment" | "change" = "comment") =>
  notify({ userIds: wie.map((u) => u.id), actor: ann, kind, pageId, details: { commentId: crypto.randomUUID() } });

beforeAll(async () => {
  const admin = await cu("Beheer", true);
  [ann, bob, nikita] = await Promise.all([cu("Ann"), cu("Bob"), cu("Nikita")]);
  await zetLab(admin, "inbox-naar-nul", { fase: "testers", testers: [bob.id] });
  board = (await createDatabase(ann, { spaceId: (await ensurePrivateSpace(ann)).id }, { title: "Campagnes", template: "bord" })).id;
  await sharePage(ann, board, bob.id, "edit");
  await sharePage(ann, board, nikita.id, "comment");
  eigenaar = (await getDatabase(ann, board)).schema.properties.find((p) => p.type === "person")!.id;
  [zomer, budget, losse] = await Promise.all(["Zomeractie", "Budget januari", "Losse eindjes"].map(async (title) => (await createRow(ann, board, { title })).id));
  // Bob: drie updates over Zomeractie, één over Budget, één over Losse eindjes. Nikita: twee over Zomeractie.
  for (let i = 0; i < 3; i++) await meld([bob, nikita], zomer);
  await meld([bob], budget);
  await meld([bob], losse);
  await meld([nikita], zomer, "change");
});

describe("groeperen en afhandelen", () => {
  it("Te doen: één regel per item, met tellers in regels", async () => {
    const p = await haalInbox(bob, { weergave: "todo" });
    const titels = p.regels.map((r) => r.titel);
    expect(titels).toEqual(expect.arrayContaining(["Zomeractie", "Budget januari", "Losse eindjes"]));
    const z = p.regels.find((r) => r.pageId === zomer)!;
    expect(z).toMatchObject({ ongelezen: 3, bord: "Campagnes", magReageren: true, persoonKolom: expect.any(String) });
    expect(z.soorten.update).toBe(3);
    expect(p.tellers.todo).toBe(p.regels.length);
  });

  it("afhandelen = gelezen, per item; ongedaan maken zet alles terug", async () => {
    const voor = await handelAf(bob, { pageId: losse });
    expect(voor).toHaveLength(1);
    expect((await meldingen(bob, losse)).every((n) => n.readAt)).toBe(true);
    expect((await haalInbox(bob, { weergave: "todo" })).regels.some((r) => r.pageId === losse)).toBe(false);
    expect((await haalInbox(bob, { weergave: "done" })).regels.some((r) => r.pageId === losse)).toBe(true);
    await herstel(bob, voor);
    expect((await meldingen(bob, losse)).every((n) => !n.readAt)).toBe(true);
    // Een ander kan jouw meldingen niet afhandelen.
    expect(await handelAf(nikita, { pageId: losse })).toEqual([]);
    expect((await meldingen(bob, losse)).every((n) => !n.readAt)).toBe(true);
  });
});

describe("later", () => {
  it("op later: gelezen, geen mail meer, met details.later; staat onder Later", async () => {
    const tot = over(2 * UUR).toISOString();
    const voor = await zetOpLater(bob, { pageId: budget }, { tot, ofEerder: true });
    expect(voor).toHaveLength(1);
    const [n] = await meldingen(bob, budget);
    expect(n.readAt).not.toBeNull();
    expect(n.mailedAt).not.toBeNull();
    expect(n.details).toMatchObject({ later: { tot, ofEerder: true, gezetOp: expect.any(String) } });
    const mailedAt = n.mailedAt!.getTime();
    // De mailronde (na meer dan tien minuten) slaat hem over.
    const send = vi.fn(async () => {});
    await runNotificationMails(over(11 * 60_000), { send });
    expect((await meldingen(bob, budget))[0].mailedAt!.getTime()).toBe(mailedAt);
    const later = await haalInbox(bob, { weergave: "later" });
    expect(later.regels.map((r) => [r.pageId, r.later?.tot])).toEqual([[budget, tot]]);
    expect(later.tellers.later).toBe(1);
    expect((await haalInbox(bob, { weergave: "todo" })).regels.some((r) => r.pageId === budget)).toBe(false);
    expect((await haalInbox(bob, { weergave: "done" })).regels.some((r) => r.pageId === budget)).toBe(false);
  });

  it("terug op tijd: bij het ophalen van de inbox en in de minuutronde, met terugOm tijd", async () => {
    const p = await haalInbox(bob, { weergave: "todo" }, over(3 * UUR));
    const terug = p.regels[0];
    expect(terug.pageId).toBe(budget);
    expect(terug.terug).toMatchObject({ om: "tijd" });
    expect(terug.later).toBeNull();
    const [n] = await meldingen(bob, budget);
    expect(n.readAt).toBeNull();
    expect(n.details).not.toHaveProperty("later");

    // Nog een keer, nu via de ronde zelf (los van de flag: ook voor wie hem niet heeft).
    await meld([nikita], budget);
    await db.update(notifications).set({ readAt: new Date(), details: { later: { tot: over(-60_000).toISOString(), ofEerder: false } } }).where(eq(notifications.userId, nikita.id));
    expect(await zetTerugVanLater(new Date(), nikita.id)).toBeGreaterThan(0);
    expect((await db.select().from(notifications).where(eq(notifications.userId, nikita.id))).every((x) => !x.readAt && d(x).terugOm === "tijd")).toBe(true);
  });

  it("of eerder: terug zodra er iets gebeurt (notify), met wie en wat; zonder ofEerder blijft hij liggen", async () => {
    await handelAf(bob, { pageId: budget });
    await zetOpLater(bob, { pageId: zomer }, { tot: over(48 * UUR).toISOString(), ofEerder: true });
    await zetOpLater(bob, { pageId: losse }, { tot: over(48 * UUR).toISOString(), ofEerder: false });
    await meld([bob], zomer);
    await meld([bob], losse);
    const z = await meldingen(bob, zomer);
    expect(z).toHaveLength(4);
    expect(z.every((n) => !n.readAt)).toBe(true);
    const oud = z.filter((n) => d(n).terugOm);
    expect(oud).toHaveLength(3);
    expect(oud[0].details).toMatchObject({ terugOm: "activiteit", terugWie: ann.name, terugSoort: "comment" });
    expect(oud[0].details).not.toHaveProperty("later");
    const l = await meldingen(bob, losse);
    expect(l.filter((n) => n.readAt && d(n).later)).toHaveLength(1);
    const p = await haalInbox(bob, { weergave: "todo" });
    expect(p.regels[0]).toMatchObject({ pageId: zomer, terug: { om: "activiteit", wie: ann.name } });
  });

  it("hooguit 90 dagen vooruit, niet in het verleden", async () => {
    await expect(zetOpLater(bob, { pageId: zomer }, { tot: over(91 * 24 * UUR).toISOString() })).rejects.toThrow(/90/);
    await expect(zetOpLater(bob, { pageId: zomer }, { tot: over(-UUR).toISOString() })).rejects.toThrow();
    await expect(runTool(bob, "update_notification", { pageId: zomer, later: { tot: over(91 * 24 * UUR).toISOString() } })).rejects.toThrow(/90/);
    expect((await meldingen(bob, zomer)).every((n) => !n.readAt)).toBe(true);
  });

  it("Alles afhandelen laat Later met rust, telt items (niet meldingen) en is terug te draaien", async () => {
    current = bob;
    const acties = await import("@/app/inbox-actions");
    const tot = over(5 * UUR).toISOString();
    const eerst = await zetOpLater(bob, { pageId: budget }, { tot, ofEerder: true });
    const { todo: teDoen, later } = (await haalInbox(bob, { weergave: "todo" })).tellers;
    expect(later).toBeGreaterThan(0);
    expect(teDoen).toBeGreaterThan(1);
    const r = await acties.handelAfAction({ alles: true });
    if (!r.ok) throw new Error(r.error);
    expect(r.regels).toBe(teDoen);
    expect(r.standen.length).toBeGreaterThan(teDoen);
    expect(r.tellers).toMatchObject({ todo: 0, later });
    expect((await meldingen(bob, budget)).some((n) => (d(n).later as { tot?: string } | undefined)?.tot === tot)).toBe(true);
    // En hij komt gewoon terug.
    expect(await acties.herstelAction(r.standen)).toMatchObject({ ok: true, tellers: { todo: teDoen, later } });
    await herstel(bob, eerst);
  });

  it("later vanuit Afgehandeld: de nieuwste melding van het item gaat op later; ongedaan maken zet hem terug", async () => {
    expect((await meldingen(bob, budget)).every((n) => n.readAt && !d(n).later)).toBe(true);
    const voor = await zetOpLater(bob, { pageId: budget }, { tot: over(2 * UUR).toISOString(), ofEerder: true });
    expect(voor).toHaveLength(1);
    expect(voor[0]).toMatchObject({ gelezen: true, later: null });
    expect((await haalInbox(bob, { weergave: "later" })).regels.some((r) => r.pageId === budget)).toBe(true);
    expect((await haalInbox(bob, { weergave: "done" })).regels.some((r) => r.pageId === budget)).toBe(false);
    await herstel(bob, voor);
    expect((await haalInbox(bob, { weergave: "done" })).regels.some((r) => r.pageId === budget)).toBe(true);
    // Niet de meldingen van een ander.
    expect((await meldingen(ann, budget)).length).toBe(0);
    expect(await zetOpLater(ann, { pageId: budget }, { tot: over(2 * UUR).toISOString(), ofEerder: true })).toEqual([]);
    expect((await meldingen(bob, budget)).every((n) => n.readAt && !d(n).later)).toBe(true);
  });
});

describe("ordenen en context", () => {
  it("een open vraag van een collega staat bovenaan met de deadline erbij; na je antwoord niet meer", async () => {
    const vraag = (await createRow(ann, board, { title: "Tekst folder" })).id;
    const schema = (await getDatabase(ann, board)).schema;
    const { statusDueProperty } = await import("@/lib/notes-model");
    await updateRow(ann, vraag, { props: { [statusDueProperty(schema)!.id]: { start: "2030-01-10" } } });
    const c = await addComment(ann, vraag, { body: "Kun jij dit nakijken?" });
    await notify({ userIds: [bob.id], actor: ann, kind: "comment", pageId: vraag, details: { commentId: c.id, excerpt: "Kun jij dit nakijken?" } });
    // Daarna komt er nieuws op een ander item: nieuwer, maar geen vraag.
    await meld([bob], losse);
    const p = await haalInbox(bob, { weergave: "todo" });
    const gewoon = p.regels.filter((r) => !r.terug);
    expect(gewoon[0]).toMatchObject({ pageId: vraag, vraag: true, voorJou: true, deadline: "2030-01-10" });
    expect(gewoon.find((r) => r.pageId === losse)).toMatchObject({ vraag: false, voorJou: false, deadline: null });
    // De database en het model sorteren hetzelfde: per één opgehaald is de volgorde gelijk.
    const los = await Promise.all(p.regels.map((_, i) => haalInbox(bob, { weergave: "todo", vanaf: i, aantal: 1 })));
    expect(los.map((x) => x.regels[0].key)).toEqual(p.regels.map((r) => r.key));
    await addComment(bob, vraag, { body: "Ja, doe ik." });
    await meld([bob], vraag);
    expect((await haalInbox(bob, { weergave: "todo" })).regels.find((r) => r.pageId === vraag)).toMatchObject({ vraag: false });
    await handelAf(bob, { pageId: vraag });
  });
});

describe("Mijn dag, archiveren en verversen vanuit de Inbox", () => {
  it("M: alleen wat in Mijn werk staat kan op Mijn dag; nog een keer haalt het eraf; de nul-staat telt mee", async () => {
    const item = (await createRow(ann, board, { title: "Zonder datum" })).id;
    await expect(wisselMijnDag(bob, item)).rejects.toThrow("Ik pak het op");
    await pakOp(bob, item);
    const eerst = await vandaagInMijnWerk(bob);
    expect(await wisselMijnDag(bob, item)).toBe(true);
    expect((await getDayPlan(bob))?.ids).toContain(item);
    expect(await vandaagInMijnWerk(bob)).toBe(eerst + 1);
    expect(await wisselMijnDag(bob, item)).toBe(false);
    expect(await vandaagInMijnWerk(bob)).toBe(eerst);
  });

  it("Archiveren? bij een stil bord: alleen met dezelfde rechten als op het bord, en terug te draaien", async () => {
    const { setBoardArchivedAction } = await import("@/app/actions");
    current = bob;
    expect(await setBoardArchivedAction(board, true)).toMatchObject({ ok: false });
    current = ann;
    expect(await setBoardArchivedAction(board, true)).toMatchObject({ ok: true });
    expect(await setBoardArchivedAction(board, false)).toMatchObject({ ok: true });
  });

  it("stil verversen haalt evenveel regels op als er stonden, ook meer dan honderd", async () => {
    current = bob;
    const nu = Date.now();
    await db.insert(notifications).values(Array.from({ length: 130 }, (_, i) => ({ userId: bob.id, actorId: ann.id, kind: "space", readAt: new Date(), createdAt: new Date(nu - i * 1000) })));
    const { haalInboxAction } = await import("@/app/inbox-actions");
    const r = await haalInboxAction("done", 0, "", 120);
    if (!r.ok) throw new Error(r.error);
    expect(r.regels).toHaveLength(120);
    expect(new Set(r.regels.map((x) => x.key)).size).toBe(120);
    expect(r.meer).toBe(true);
    expect(await haalInboxAction("done")).toMatchObject({ ok: true, regels: { length: 40 } });
    await db.delete(notifications).where(and(eq(notifications.userId, bob.id), eq(notifications.kind, "space")));
  });
});

describe("de bel", () => {
  it("telt met de flag items (gelijk aan Te doen), zonder de flag meldingen", async () => {
    expect(await unreadCount(bob)).toBe((await haalInbox(bob, { weergave: "todo" })).tellers.todo);
    const vanNikita = await db.select().from(notifications).where(eq(notifications.userId, nikita.id));
    const open = vanNikita.filter((n) => !n.readAt);
    expect(new Set(open.map((n) => n.pageId)).size).toBeLessThan(open.length);
    expect(await unreadCount(nikita)).toBe(open.length);
  });
});

describe("antwoorden in de regel", () => {
  it("geeft de laatste twee updates zelf, status, wie erbij staat en de deadline; niet zonder toegang", async () => {
    const item = (await createRow(ann, board, { title: "Banner" })).id;
    for (const body of ["Eerste", "**Tweede**", "Derde"]) await addComment(ann, item, { body });
    await updateRow(ann, item, { props: { [eigenaar]: [ann.id] } });
    const s = await regelStand(bob, item);
    expect(s.updates.map((u) => [u.wie, u.tekst])).toEqual([[ann.name, "Tweede"], [ann.name, "Derde"]]);
    expect(s).toMatchObject({ eigenaren: [ann.name], ikErbij: false, deadline: null, klaar: false });
    await pakOp(bob, item);
    expect((await regelStand(bob, item)).ikErbij).toBe(true);
    const prive = (await createRow(ann, (await createDatabase(ann, { spaceId: (await ensurePrivateSpace(ann)).id }, { title: "Privé", template: "bord" })).id, { title: "Geheim" })).id;
    await expect(regelStand(bob, prive)).rejects.toThrow();
  });
});

describe("Ik pak het op", () => {
  it("zet jou in de personenkolom; ongedaan maken zet hem terug", async () => {
    const r = await pakOp(bob, zomer);
    expect(r).toMatchObject({ propId: eigenaar, voor: [], al: false });
    expect(await personen(zomer)).toEqual([bob.id]);
    expect((await pakOp(bob, zomer)).al).toBe(true);
    await zetPersonenTerug(bob, zomer, r.propId, r.voor);
    expect(await personen(zomer)).toEqual([]);
    // Alleen wie het item mag bewerken.
    await expect(pakOp(nikita, zomer)).rejects.toThrow();
  });
});

describe("API en MCP", () => {
  it("met de flag: grouped, en per item afhandelen of op later zetten", async () => {
    const lijst = (await runTool(bob, "list_notifications", { grouped: true })) as { view: string; groups: { pageId: string; title: string; summary: string; unread: number }[]; counts: { todo: number } };
    expect(lijst.view).toBe("todo");
    const z = lijst.groups.find((g) => g.pageId === zomer)!;
    expect(z).toMatchObject({ title: "Zomeractie", unread: 4, summary: "4 updates" });

    expect(await runTool(bob, "update_notification", { pageId: zomer, read: true })).toMatchObject({ ok: true, changed: 4 });
    const done = (await runTool(bob, "list_notifications", { grouped: true, view: "done", search: "zomer" })) as { groups: { pageId: string }[] };
    expect(done.groups.map((g) => g.pageId)).toEqual([zomer]);

    // Terug naar Te doen, dan op later (later geldt voor wat nog open staat).
    expect(await runTool(bob, "update_notification", { pageId: zomer, read: false })).toMatchObject({ ok: true, changed: 4 });
    const tot = over(5 * UUR).toISOString();
    expect(await runTool(bob, "update_notification", { pageId: zomer, later: { tot } })).toMatchObject({ ok: true, changed: 4 });
    const later = (await runTool(bob, "list_notifications", { grouped: true, view: "later" })) as { groups: { pageId: string; later: { tot: string; ofEerder: boolean } }[] };
    expect(later.groups.find((g) => g.pageId === zomer)!.later).toEqual({ tot, ofEerder: true });
    await runTool(bob, "update_notification", { pageId: zomer, later: null });
    expect((await meldingen(bob, zomer)).every((n) => !n.readAt && !d(n).later)).toBe(true);

    expect(await runTool(bob, "mark_notifications_read", { pageId: zomer })).toMatchObject({ ok: true, changed: 4 });
    await runTool(bob, "update_notification", { pageId: budget, read: false });
    const ids = (await meldingen(bob, budget)).map((n) => n.id);
    await runTool(bob, "mark_notifications_read", { ids, later: { tot, ofEerder: false } });
    expect((await meldingen(bob, budget)).every((n) => n.readAt && (d(n).later as { ofEerder: boolean }).ofEerder === false)).toBe(true);
  });

  it("zonder de flag: de nieuwe parameters weigeren netjes, bestaande aanroepen werken zoals altijd", async () => {
    const [n] = (await db.select().from(notifications).where(eq(notifications.userId, nikita.id))).filter((x) => x.pageId === zomer);
    await expect(runTool(nikita, "list_notifications", { grouped: true })).rejects.toThrow(/Homebase Labs/);
    await expect(runTool(nikita, "update_notification", { pageId: zomer, read: true })).rejects.toThrow(/Homebase Labs/);
    await expect(runTool(nikita, "update_notification", { id: n.id, later: { tot: over(UUR).toISOString() } })).rejects.toThrow(/Homebase Labs/);
    await expect(runTool(nikita, "mark_notifications_read", { pageId: zomer })).rejects.toThrow(/Homebase Labs/);
    await expect(runTool(nikita, "list_notifications", { view: "later" })).rejects.toThrow(/grouped/);
    expect((await db.select().from(notifications).where(eq(notifications.id, n.id)))[0].readAt).toBeNull();

    const oud = (await runTool(nikita, "list_notifications", {})) as { unread: number; counts: Record<string, number>; items: { id: string }[] };
    expect(Object.keys(oud).sort()).toEqual(["counts", "items", "unread"]);
    expect(oud.items.length).toBe(oud.unread);
    expect(await runTool(nikita, "update_notification", { id: n.id, read: true })).toEqual({ ok: true });
    expect(await runTool(nikita, "mark_notifications_read", {})).toEqual({ ok: true });
    expect((await unreadPerTab(nikita)).all).toBe(0);
  });

  it("zonder de flag blijft de oude Inbox precies hetzelfde", async () => {
    await meld([nikita], losse);
    const voor = [await listNotifications(nikita, 40), await unreadPerTab(nikita)];
    // De nieuwe Inbox van een ander en de ronde "terug van later" raken Nikita's meldingen niet.
    await haalInbox(bob, { weergave: "todo" });
    await zetTerugVanLater();
    await handelAf(bob, { alles: true });
    expect([await listNotifications(nikita, 40), await unreadPerTab(nikita)]).toEqual(voor);
    const items = voor[0] as Awaited<ReturnType<typeof listNotifications>>;
    expect(items.every((i) => !("later" in (i.details ?? {})))).toBe(true);
  });

  it("de serveracties weigeren zonder flag", async () => {
    const acties = await import("@/app/inbox-actions");
    current = nikita;
    expect(await acties.haalInboxAction("todo")).toEqual({ ok: false, error: expect.stringMatching(/Homebase Labs/) });
    expect(await acties.handelAfAction({ pageId: losse })).toMatchObject({ ok: false });
    current = bob;
    const r = await acties.haalInboxAction("todo");
    expect(r.ok).toBe(true);
  });
});
