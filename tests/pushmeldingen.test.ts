import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { notifications, pushSubscriptions } from "@/db/schema";
import { ensurePrivateSpace, createPage, sharePage, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { listPushDevices, pushNotifications, pushPublicKey, sendTestPush, subscribePush, unsubscribePush } from "@/lib/push";
import { deviceLabel, isPushEndpoint, pushPayload } from "@/lib/push-model";
import { runTool } from "@/lib/api/tools";

/** R23: pushmeldingen op telefoon en computer. */

const stamp = Date.now();
const mk = async (name: string): Promise<CurrentUser> => {
  const u = await upsertUserFromLogin({ entraOid: null, email: `push-${name}-${stamp}@test.local`, name: `${name} ${stamp}` });
  return { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
};
const sub = (n: number) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/test-${stamp}-${n}`, keys: { p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM", auth: "tBHItJI5svbpez7KI4CCXg" } });
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";

let ann: CurrentUser, bob: CurrentUser, page: string;

beforeAll(async () => {
  [ann, bob] = await Promise.all([mk("Ann"), mk("Bob")]);
  page = (await createPage(bob, { spaceId: (await ensurePrivateSpace(bob)).id, title: `Lancering ${stamp}` })).id;
});

describe("pushmeldingen (puur)", () => {
  it("neemt alleen adressen van echte pushdiensten aan", () => {
    expect(isPushEndpoint("https://fcm.googleapis.com/fcm/send/abc")).toBe(true);
    expect(isPushEndpoint("https://web.push.apple.com/QGx")).toBe(true);
    expect(isPushEndpoint("https://updates.push.services.mozilla.com/wpush/v2/x")).toBe(true);
    expect(isPushEndpoint("https://db5p.notify.windows.com/w/?token=x")).toBe(true);
    expect(isPushEndpoint("http://fcm.googleapis.com/fcm/send/abc")).toBe(false);
    expect(isPushEndpoint("https://fcm.googleapis.com.evil.example/x")).toBe(false);
    expect(isPushEndpoint("https://169.254.169.254/latest")).toBe(false);
    expect(isPushEndpoint("https://user:pw@fcm.googleapis.com/x")).toBe(false);
    expect(isPushEndpoint("https://fcm.googleapis.com:8443/x")).toBe(false);
    expect(isPushEndpoint("geen adres")).toBe(false);
  });

  it("herkent het apparaat", () => {
    expect(deviceLabel(IPHONE)).toBe("iPhone");
    expect(deviceLabel("Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36")).toBe("Chrome op Android");
    expect(deviceLabel("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36 Edg/130.0")).toBe("Edge op Windows");
    expect(deviceLabel(null)).toBe("Onbekend apparaat");
  });

  it("de melding: zelfde zin als het belletje, met een link en een ingekorte tekst", () => {
    const p = pushPayload({ id: "n1", kind: "comment", createdAt: "", read: false, actorName: "Bob", pageId: "p1", pageTitle: "Lancering", spaceId: null, spaceName: null, details: { excerpt: "x".repeat(300), commentId: "c1" }, saved: false, itemOf: null, canReply: true });
    expect(p.title).toBe("Bob schreef een update bij Lancering");
    expect(p.body.length).toBeLessThanOrEqual(180);
    expect(p.url).toBe("/p/p1#reactie-c1");
    expect(p.tag).toBe("n1");
  });
});

describe("pushmeldingen (server)", () => {
  it("maakt één keer sleutels en houdt die vast", async () => {
    const a = await pushPublicKey();
    expect(a).toMatch(/^[A-Za-z0-9_-]{80,}$/);
    expect(await pushPublicKey()).toBe(a);
  });

  it("aanmelden, nog eens aanmelden (geen dubbele rij) en een vreemd adres weigeren", async () => {
    await subscribePush(ann, sub(1), IPHONE);
    await subscribePush(ann, sub(1), IPHONE);
    const list = await listPushDevices(ann);
    expect(list).toHaveLength(1);
    expect(list[0]!.device).toBe("iPhone");
    await expect(subscribePush(ann, { endpoint: "https://evil.example/x", keys: sub(1).keys }, IPHONE)).rejects.toThrow(/pushdienst/);
    await expect(subscribePush(ann, { endpoint: sub(9).endpoint }, IPHONE)).rejects.toThrow();
  });

  it("een gedeelde computer: het adres gaat over naar wie nu inlogt", async () => {
    await subscribePush(bob, sub(2), "Chrome/1 Windows");
    await subscribePush(ann, sub(2), "Chrome/1 Windows");
    expect(await listPushDevices(bob)).toHaveLength(0);
    expect(await listPushDevices(ann)).toHaveLength(2);
  });

  it("stuurt meldingen met de rechten van de ontvanger, en ruimt verlopen abonnementen op", async () => {
    await sharePage(bob, page, ann.id, "edit");
    const [n] = await db.select().from(notifications).where(eq(notifications.userId, ann.id));
    const sent: { endpoint: string; payload: { title: string; body: string; url: string } }[] = [];
    const result = await pushNotifications([{ id: n!.id, userId: ann.id }], {
      send: async (s, payload) => {
        if (s.endpoint === sub(2).endpoint) throw Object.assign(new Error("Gone"), { statusCode: 410 });
        sent.push({ endpoint: s.endpoint, payload: JSON.parse(payload) });
        return { statusCode: 201 };
      },
    });
    expect(result).toEqual({ sent: 1, removed: 1, failed: 0 });
    expect(sent[0]!.payload.title).toBe(`Bob ${stamp} deelde een pagina met je`);
    expect(sent[0]!.payload.url).toBe(`/p/${page}`);
    expect(await listPushDevices(ann)).toHaveLength(1);
    expect((await listPushDevices(ann))[0]!.lastUsedAt).not.toBeNull();
  });

  it("proefmelding, afmelden alleen voor jezelf, en via de API", async () => {
    let calls = 0;
    expect(await sendTestPush(ann, { send: async () => (calls++, { statusCode: 201 }) })).toBe(1);
    expect(calls).toBe(1);
    await expect(sendTestPush(bob, { send: async () => ({ statusCode: 201 }) })).rejects.toThrow(/geen enkel apparaat/);
    const [mine] = await listPushDevices(ann);
    expect(await unsubscribePush(bob, { id: mine!.id })).toBe(0);
    const viaApi = (await runTool(ann, "list_push_devices", {})) as { id: string }[];
    expect(viaApi.map((d) => d.id)).toEqual([mine!.id]);
    expect(await runTool(ann, "remove_push_device", { id: mine!.id })).toEqual({ removed: 1 });
    expect(await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, ann.id))).toHaveLength(0);
  });
});
