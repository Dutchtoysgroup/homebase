import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { automationRuns } from "@/db/schema";
import { ensurePrivateSpace, sharePage, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { addSubitem, createDatabase, createRow, getDatabase, updateRow } from "@/lib/databases";
import { listAutomations, saveAutomation } from "@/lib/automations";
import { actionSchema, describeAutomation } from "@/lib/automation-model";
import { isPrivateAddress, isWebhookUrl, maskWebhookUrl, webhookPayload } from "@/lib/webhook-model";
import { postWebhook, signWebhook } from "@/lib/webhook";
import { amsterdamMoment, buildInvite } from "@/lib/ics";
import { mimeOf } from "@/lib/mail";
import { getBacklinks } from "@/lib/backlinks";
import { myTasks } from "@/lib/databases";
import type { DbSchema } from "@/lib/db-model";

/** Plan 4.7: de nieuwe acties (op klaar, to-do, uitnodiging voor Outlook, webhook). */

const stamp = Date.now();
const cu = async (name: string): Promise<CurrentUser> => {
  const u = await upsertUserFromLogin({ entraOid: null, email: `aa-${name}-${stamp}@test.local`, name });
  return { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
};
let ann: CurrentUser, bob: CurrentUser, board: string, schema: DbSchema;
const col: Record<string, string> = {};
const opt: Record<string, string> = {};

beforeAll(async () => {
  [ann, bob] = await Promise.all([cu("Ann"), cu("Bob")]);
  board = (await createDatabase(ann, { spaceId: (await ensurePrivateSpace(ann)).id }, { title: "Campagnes", template: "bord" })).id;
  await sharePage(ann, board, bob.id, "edit");
  // Subitems erbij (die krijgen hun eigen kolommen).
  await addSubitem(ann, (await createRow(ann, board, { title: "Opzet" })).id, { title: "Eerste subitem" });
  schema = (await getDatabase(ann, board)).schema;
  const item = schema.properties.filter((p) => p.level !== "subitem");
  const sub = schema.properties.filter((p) => p.level === "subitem");
  col.status = item.find((p) => p.type === "status" && p.id !== schema.board!.groupProperty)!.id;
  col.eigenaar = item.find((p) => p.type === "person")!.id;
  col.datum = item.find((p) => p.type === "date")!.id;
  col.subStatus = sub.find((p) => p.type === "status")!.id;
  const status = schema.properties.find((p) => p.id === col.status)!;
  opt.klaar = status.options!.find((o) => o.group === "done")!.id;
  opt.subKlaar = schema.properties.find((p) => p.id === col.subStatus)!.options!.find((o) => o.group === "done")!.id;
});

const runsOf = (id: string) => db.select().from(automationRuns).where(eq(automationRuns.automationId, id));
const propsOf = async (rowId: string) => (await getDatabase(ann, board)).rows.find((r) => r.id === rowId)!.props;

describe("webhook-regels", () => {
  it("staat alleen https naar internet toe", () => {
    expect(isWebhookUrl("https://hooks.zapier.com/hooks/catch/1/abc")).toBe(true);
    expect(isWebhookUrl("https://prod-12.westeurope.logic.azure.com:443/workflows/x")).toBe(true);
    for (const bad of [
      "http://hooks.zapier.com/x",
      "https://localhost/x",
      "https://app.localhost/x",
      "https://server.local/x",
      "https://127.0.0.1/x",
      "https://10.1.2.3/x",
      "https://192.168.1.10/x",
      "https://169.254.169.254/latest/meta-data",
      "https://[::1]/x",
      "https://[fd00::1]/x",
      "https://example.com:8443/x",
      "https://user:pw@example.com/x",
      "https://intranet/x",
      "ftp://example.com",
      "geen url",
    ]) {
      expect(isWebhookUrl(bad), bad).toBe(false);
    }
  });

  it("herkent interne adressen", () => {
    expect(isPrivateAddress("172.20.0.1")).toBe(true);
    expect(isPrivateAddress("100.64.0.1")).toBe(true);
    expect(isPrivateAddress("::ffff:10.0.0.1")).toBe(true);
    expect(isPrivateAddress("fe80::1")).toBe(true);
    expect(isPrivateAddress("8.8.8.8")).toBe(false);
    expect(isPrivateAddress("2606:4700::1111")).toBe(false);
  });

  it("verbergt het adres en ondertekent het bericht", () => {
    expect(maskWebhookUrl("https://hooks.zapier.com/hooks/catch/1/geheim")).toBe("https://hooks.zapier.com/…");
    expect(signWebhook("{}", "sleutel")).toMatch(/^sha256=[0-9a-f]{64}$/);
    const p = webhookPayload({ automation: { id: "a", name: "x" }, board: { id: "b", title: "B", url: "u" }, item: null, actor: { name: "Ann" }, message: "hoi" }, new Date("2026-12-06T10:00:00Z"));
    expect(p).toMatchObject({ event: "automation", sentAt: "2026-12-06T10:00:00.000Z", message: "hoi" });
  });

  it("weigert te versturen naar een intern adres", async () => {
    await expect(postWebhook("https://127.0.0.1/x", webhookPayload({ automation: { id: "a", name: "x" }, board: { id: "b", title: "B", url: "u" }, item: null, actor: { name: "A" }, message: "" }))).rejects.toThrow(/niet toegestaan/);
  });

  it("een automatisering met een intern adres wordt niet opgeslagen", () => {
    expect(actionSchema.safeParse({ type: "webhook", url: "https://192.168.0.5/hook" }).success).toBe(false);
    expect(actionSchema.safeParse({ type: "webhook", url: "https://hook.eu1.make.com/abc" }).success).toBe(true);
  });
});

describe("uitnodiging voor Outlook", () => {
  const base = { uid: "a.b@homebase", sequence: 3, organizer: { name: "Homebase", email: "automation@example.com" }, attendees: [{ name: "Ann de Vries", email: "ann@example.com" }], title: "Fotoshoot", description: "Regel 1\nRegel 2", url: "https://x/p/1", minutes: 45, now: new Date("2026-12-06T10:00:00Z") };

  it("met tijd: in Nederlandse tijd, met de gekozen duur", () => {
    const ics = buildInvite({ ...base, start: "2026-12-08T14:30" });
    expect(ics).toContain("METHOD:REQUEST");
    expect(ics).toContain("UID:a.b@homebase");
    expect(ics).toContain("SEQUENCE:3");
    expect(ics).toContain("DTSTART:20261208T133000Z");
    expect(ics).toContain("DTEND:20261208T141500Z");
    // Lange regels zijn gevouwen (RFC 5545); uitgevouwen staat de genodigde er gewoon.
    expect(ics.replace(/\r\n /g, "")).toContain('ATTENDEE;ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=FALSE;CN="Ann de Vries":mailto:ann@example.com');
    expect(ics).toContain("DESCRIPTION:Regel 1\\nRegel 2");
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
  });

  it("zomertijd en een eindtijd uit de kolom", () => {
    expect(amsterdamMoment("2026-07-01", "09:00").toISOString()).toBe("2026-07-01T07:00:00.000Z");
    const ics = buildInvite({ ...base, start: "2026-07-01T09:00", end: "2026-07-01T11:00" });
    expect(ics).toContain("DTSTART:20260701T070000Z");
    expect(ics).toContain("DTEND:20260701T090000Z");
  });

  it("zonder tijd: de hele dag, of meer dagen bij een periode", () => {
    const one = buildInvite({ ...base, start: "2026-12-08" });
    expect(one).toContain("DTSTART;VALUE=DATE:20261208");
    expect(one).toContain("DTEND;VALUE=DATE:20261209");
    const more = buildInvite({ ...base, start: "2026-12-08", end: "2026-12-10" });
    expect(more).toContain("DTEND;VALUE=DATE:20261211");
  });

  it("de mail heeft een text/calendar-deel dat Outlook als uitnodiging leest", async () => {
    const mime = (await mimeOf({ via: "smtp", from: "automation@example.com", fromName: "Homebase", host: "x", port: 587, secure: false }, { to: "ann@example.com", subject: "Fotoshoot", text: "t", html: "<p>t</p>", invite: buildInvite({ ...base, start: "2026-12-08" }) })).toString();
    expect(mime).toMatch(/Content-Type: text\/calendar; charset=utf-8; method=REQUEST/i);
  });
});

describe("nieuwe acties op een bord", () => {
  it("beschrijft de acties als zin", () => {
    const s = describeAutomation(
      {
        trigger: { type: "itemCreated" },
        conditions: [],
        actions: [
          { type: "complete" },
          { type: "todo", to: { users: [], columns: [col.eigenaar] }, title: "Nakijken", dateColumn: col.datum },
          { type: "meeting", to: { users: [], columns: [col.eigenaar] }, dateColumn: col.datum, title: "{item}", minutes: 30, message: "" },
          { type: "webhook", url: "https://hooks.zapier.com/x" },
        ],
      },
      schema,
    );
    expect(s).toContain("zet het item op klaar");
    expect(s).toContain('maak een to-do "Nakijken" voor iedereen in');
    expect(s).toContain("nodig iedereen in");
    expect(s).toContain("roep een webhook aan (hooks.zapier.com)");
    expect(describeAutomation({ level: "subitem", trigger: { type: "itemCreated" }, conditions: [], actions: [{ type: "complete", on: "parent" }] }, schema)).toContain("zet het hoofditem op klaar");
  });

  it("zet het hoofditem op klaar als een subitem klaar is", async () => {
    const { id } = await saveAutomation(ann, board, {
      level: "subitem",
      trigger: { type: "columnChanged", column: col.subStatus, to: opt.subKlaar },
      actions: [{ type: "complete", on: "parent" }],
    });
    const parent = await createRow(ann, board, { title: "Lancering" });
    const child = await addSubitem(ann, parent.id, { title: "Banner" });
    await updateRow(ann, child.id, { props: { [col.subStatus]: opt.subKlaar } });
    expect((await propsOf(parent.id))[col.status]).toBe(opt.klaar);
    expect((await runsOf(id)).at(-1)?.status).toBe("ok");
  });

  it("maakt een to-do voor de eigenaar, met de datum van het item en een link terug", async () => {
    await saveAutomation(ann, board, {
      trigger: { type: "personAssigned", column: col.eigenaar },
      actions: [{ type: "todo", to: { users: [], columns: [col.eigenaar] }, title: "Briefing lezen: {item}", dateColumn: col.datum }],
    });
    const row = await createRow(ann, board, { title: "Kerstvideo", props: { [col.datum]: { start: "2026-12-18" } } });
    await updateRow(ann, row.id, { props: { [col.eigenaar]: [bob.id] } });
    const todo = (await myTasks(bob)).find((x) => x.title === "Briefing lezen: Kerstvideo");
    expect(todo).toBeTruthy();
    expect(todo!.day).toBe("2026-12-18");
    expect(todo!.kind).toBe("todo");
    // Het item toont de to-do onder Notities (verwijzingen), maar alleen voor Bob: het is zijn to-do.
    expect((await getBacklinks(bob, row.id)).some((b) => b.id === todo!.id)).toBe(true);
    expect((await getBacklinks(ann, row.id)).some((b) => b.id === todo!.id)).toBe(false);
  });

  it("een to-do of uitnodiging alleen op een datumkolom", async () => {
    await expect(
      saveAutomation(ann, board, { trigger: { type: "itemCreated" }, actions: [{ type: "todo", to: { users: [ann.id] }, title: "x", dateColumn: col.status }] }),
    ).rejects.toThrow(/geen datumkolom/);
    await expect(
      saveAutomation(ann, board, { trigger: { type: "itemCreated" }, actions: [{ type: "meeting", to: { users: [] }, dateColumn: col.datum, title: "x", message: "" }] }),
    ).rejects.toThrow(/wie de uitnodiging krijgt/);
  });

  it("zonder mailinstellingen komt een uitnodiging als fout in het logboek, niet bij de gebruiker", async () => {
    const { id } = await saveAutomation(ann, board, {
      trigger: { type: "nameChanged" },
      actions: [{ type: "meeting", to: { users: [ann.id] }, dateColumn: col.datum, title: "{item}", message: "" }],
    });
    const row = await createRow(ann, board, { title: "Shoot", props: { [col.datum]: { start: "2026-12-20T10:00" } } });
    await updateRow(ann, row.id, { title: "Shoot 2" });
    const runs = await runsOf(id);
    expect(runs.at(-1)?.status).toBe("error");
    expect(runs.at(-1)?.message).toMatch(/Mail versturen/);
  });

  it("toont adres en sleutel van een webhook alleen aan wie hem mag wijzigen", async () => {
    await saveAutomation(ann, board, {
      name: "Naar Zapier",
      trigger: { type: "itemDeleted" },
      actions: [{ type: "webhook", url: "https://hooks.zapier.com/hooks/catch/1/geheim", secret: "s3cret" }],
    });
    const mine = (await listAutomations(ann, board)).automations.find((a) => a.name === "Naar Zapier")!;
    expect(mine.actions[0]).toMatchObject({ url: "https://hooks.zapier.com/hooks/catch/1/geheim", secret: "s3cret" });
    const theirs = (await listAutomations(bob, board)).automations.find((a) => a.name === "Naar Zapier")!;
    expect(theirs.canChange).toBe(false);
    expect(theirs.actions[0]).toMatchObject({ url: "https://hooks.zapier.com/…", secret: "••••" });
  });
});
