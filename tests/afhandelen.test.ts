import { beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { notifications } from "@/db/schema";
import { ensurePrivateSpace, sharePage, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { haalStapel, haalStapelVoor } from "@/lib/afhandelen";
import { bouwKaarten, ververs, vooraan, type Kaart } from "@/lib/afhandelen-model";
import { createDatabase, createRow, getDatabase, updateRow, type Task } from "@/lib/databases";
import { handelAf } from "@/lib/inbox-nul";
import type { InboxRegel } from "@/lib/inbox-nul-model";
import { runTool } from "@/lib/api/tools";
import { zetLab } from "@/lib/labs";
import { notify } from "@/lib/notifications";
import { pushNotifications, subscribePush } from "@/lib/push";
import { afhandelStapelAction, handelAfAction, haalInboxAction } from "@/app/inbox-actions";

/** "Even afhandelen" op de telefoon (Labs, mobiel-duim): welke kaarten, in welke volgorde, en de pushmelding. */

let current: CurrentUser;
vi.mock("@/lib/session", () => ({ requireUser: async () => current, requireRealUser: async () => current }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));

const NU = "2026-06-10T12:00";
const regel = (key: string, soorten: InboxRegel["soorten"]) => ({ key, pageId: key.startsWith("n:") ? null : key, ids: [`${key}-m`], soorten, meldingen: [] }) as unknown as InboxRegel;
const taak = (id: string, day: string | null, extra: Partial<Task> = {}) => ({ id, title: id, day, time: null, kind: "item", parentId: null, forItemId: null, canEdit: true, ...extra }) as Task;
const keys = (k: Kaart[]) => k.map((x) => x.key);

describe("bouwKaarten (puur)", () => {
  it("nieuws eerst, daarna wat te laat is, het oudste vooraan", () => {
    const k = bouwKaarten([regel("a", { update: 2 })], [taak("b", "2026-06-09"), taak("c", "2026-06-01"), taak("d", "2026-06-10"), taak("e", null)], NU);
    expect(keys(k)).toEqual(["m:a", "t:c", "t:b"]);
  });
  it("alleen een herinnering bij open werk is het werk zelf; is het werk al klaar, dan blijft het nieuws", () => {
    const k = bouwKaarten([regel("a", { herinnering: 1 }), regel("weg", { herinnering: 1 })], [taak("a", "2026-06-20")], NU);
    expect(keys(k)).toEqual(["t:a", "m:weg"]);
    expect(k[0]!.regel?.key).toBe("a");
  });
  it("nieuws en te laat over hetzelfde item staan na elkaar, en nergens dubbel", () => {
    const k = bouwKaarten([regel("a", { update: 1, herinnering: 1 }), regel("b", { vermelding: 1 })], [taak("a", "2026-06-01")], NU);
    expect(keys(k)).toEqual(["m:a", "t:a", "m:b"]);
  });
  it("met een herinnering in de toekomst staat het al op later", () => {
    expect(bouwKaarten([], [taak("a", "2026-06-01", { reminder: "2026-06-11T09:00" })], NU)).toEqual([]);
    expect(keys(bouwKaarten([], [taak("a", "2026-06-01", { reminder: "2026-06-10T09:00" })], NU))).toEqual(["t:a"]);
  });
  it("een te late to-do onder een te laat item krijgt ook een kaart; een to-do zonder datum daar niet", () => {
    const todo = (id: string, day: string | null) => taak(id, day, { kind: "todo", forItemId: "a", forItemTitle: "a" });
    expect(keys(bouwKaarten([], [taak("a", "2026-06-02"), todo("b", "2026-06-04"), todo("c", null)], NU))).toEqual(["t:a", "t:b"]);
  });
  it("vooraan en ververs: de volgorde blijft, klaar valt weg, nieuw komt achteraan", () => {
    const [a, b, c, d] = ["a", "b", "c", "d"].map((x) => ({ key: `m:${x}`, regel: regel(x, { update: 1 }), taak: null })) as [Kaart, Kaart, Kaart, Kaart];
    expect(keys(vooraan([a, b, c], "c"))).toEqual(["m:c", "m:a", "m:b"]);
    expect(keys(vooraan([a, b], "x"))).toEqual(["m:a", "m:b"]);
    const r = ververs([a, b, c], [d, c, b], new Set(["m:b"]));
    expect(keys(r.kaarten)).toEqual(["m:a", "m:b", "m:c", "m:d"]);
    expect([...r.weg]).toEqual(["m:a", "m:b"]);
    // Het nieuws over a is gelezen, het werk zelf bleef over: op dezelfde plek, niet achteraan.
    const o = ververs([a, b], [b, { key: "t:a", regel: null, taak: taak("a", "2026-06-01") }], new Set());
    expect(keys(o.kaarten)).toEqual(["m:a", "t:a", "m:b"]);
    expect([...o.weg]).toEqual(["m:a"]);
  });
});

describe("de stapel en de pushmelding", () => {
  const stamp = Date.now();
  const cu = async (name: string, isAdmin = false): Promise<CurrentUser> => {
    const u = await upsertUserFromLogin({ entraOid: null, email: `afh-${name}-${stamp}@test.local`, name: `${name} ${stamp}`, isAdmin });
    return { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
  };
  let ann: CurrentUser, bob: CurrentUser, cas: CurrentUser, laat: string, nieuws: string;
  const melding = async (user: CurrentUser, pageId: string) =>
    (await db.select().from(notifications).where(and(eq(notifications.userId, user.id), eq(notifications.pageId, pageId), eq(notifications.kind, "comment"))))[0]!;

  beforeAll(async () => {
    const admin = await cu("Beheer", true);
    [ann, bob, cas] = await Promise.all([cu("Ann"), cu("Bob"), cu("Cas")]);
    await zetLab(admin, "mobiel-duim", { fase: "testers", testers: [bob.id] });
    const board = (await createDatabase(ann, { spaceId: (await ensurePrivateSpace(ann)).id }, { title: "Campagnes", template: "bord" })).id;
    await sharePage(ann, board, bob.id, "edit");
    await sharePage(ann, board, cas.id, "comment");
    const props = (await getDatabase(ann, board)).schema.properties;
    const persoon = props.find((p) => p.type === "person")!.id;
    const datum = props.find((p) => p.type === "date")!.id;
    [laat, nieuws] = await Promise.all(["Oude flyer", "Zomeractie"].map(async (title) => (await createRow(ann, board, { title })).id));
    await updateRow(ann, laat, { props: { [persoon]: [bob.id], [datum]: { start: "2026-01-05" } } });
    await notify({ userIds: [bob.id, cas.id], actor: ann, kind: "comment", pageId: nieuws, details: { commentId: crypto.randomUUID() } });
  });

  it("nieuws en te laat werk in één stapel", async () => {
    const s = await haalStapel(bob);
    expect(keys(s.kaarten)).toEqual(expect.arrayContaining([`m:${nieuws}`, `t:${laat}`]));
    expect(s.meer).toBe(false);
  });

  it("een pushmelding opent die kaart vooraan; van een ander doet hij niets, en afgehandeld gaat hij naar het item", async () => {
    const n = await melding(bob, nieuws);
    expect((await haalStapelVoor(bob, n.id)).kaarten[0]!.key).toBe(`m:${nieuws}`);
    const vreemd = await haalStapelVoor(cas, n.id);
    expect(vreemd.naar).toBeUndefined();
    await handelAf(bob, { ids: [n.id] });
    const s = await haalStapelVoor(bob, n.id);
    expect(s.naar).toContain(`item=${nieuws}`);
    expect(keys(s.kaarten)).not.toContain(`m:${nieuws}`);
  });

  it("push: alleen op een telefoon, en alleen met de Labs-schakelaar, naar de kaart", async () => {
    const sub = (x: string) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/afh-${stamp}-${x}`, keys: { p256dh: "B".repeat(87), auth: "a".repeat(22) } });
    const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)";
    await subscribePush(bob, sub("b1"), IPHONE);
    await subscribePush(bob, sub("b2"), "Mozilla/5.0 (Windows NT 10.0) Chrome/130.0 Safari/537.36");
    await subscribePush(cas, sub("c1"), IPHONE);
    const [b, c] = [await melding(bob, nieuws), await melding(cas, nieuws)];
    const urls: Record<string, string> = {};
    await pushNotifications([{ id: b.id, userId: bob.id }, { id: c.id, userId: cas.id }], {
      send: async (s, payload) => ((urls[s.endpoint.split("-").at(-1)!] = JSON.parse(payload).url), { statusCode: 201 }),
    });
    expect(urls.b1).toBe(`/afhandelen?kaart=${b.id}`);
    expect(urls.b2).toContain(`item=${nieuws}`);
    expect(urls.c1).toContain(`item=${nieuws}`);
  });

  it("de acties werken met mobiel-duim ook zonder de nieuwe Inbox, en zonder Labs niet", async () => {
    current = bob;
    expect((await afhandelStapelAction()).ok).toBe(true);
    expect((await handelAfAction({ pageId: nieuws })).ok).toBe(true);
    expect((await haalInboxAction("todo")).ok).toBe(false);
    // Via de API hetzelfde: op later zetten kan, de gegroepeerde lijst van de nieuwe Inbox niet.
    const later = { tot: new Date(Date.now() + 3_600_000).toISOString() };
    expect(await runTool(bob, "update_notification", { pageId: nieuws, later })).toMatchObject({ ok: true });
    await expect(runTool(bob, "list_notifications", { grouped: true })).rejects.toThrow(/Homebase Labs/);
    await expect(runTool(cas, "update_notification", { pageId: nieuws, later })).rejects.toThrow(/Homebase Labs/);
    current = cas;
    expect((await afhandelStapelAction()).ok).toBe(false);
    expect((await handelAfAction({ pageId: nieuws })).ok).toBe(false);
  });
});
