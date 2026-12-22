import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { createDatabase, createRow, getDatabase } from "@/lib/databases";
import { runReminders } from "@/lib/digest";
import { DEFAULT_TEAM_MAIL, mailDue, reminderMail, type MailTask } from "@/lib/digest-model";
import { setBoardMailMuted, listMutedBoards } from "@/lib/mail-mutes";
import { getSharedSpace, setSharedSpaceMember, setTeamDeadlineMail } from "@/lib/spaces";
import { createSharedSpace } from "./team-maken";
import { runTool } from "@/lib/api/tools";

const TODAY = "2026-11-30";
const t = (id: string, day: string | null, kind: "todo" | "item" = "item", databaseId = "bord"): MailTask => ({ id, title: id, databaseTitle: "Bord", day, time: null, kind, databaseId });
const ON = { on: true, days: 3 };
const base = { today: TODAY, reminderEmail: false, deadlineMail: "team" as const, ruleOf: () => ON, muted: new Set<string>() };

describe("deadlinemails: regels (R53)", () => {
  it("eigenaar: op de dag zelf en 3 dagen ervoor, niet ertussen", () => {
    const r = mailDue([t("a", TODAY), t("b", "2026-12-01"), t("c", "2026-12-03"), t("d", "2026-12-04"), t("e", null), t("f", "2026-11-29")], base);
    expect(r.today.map((x) => x.id)).toEqual(["a"]);
    expect(r.tomorrow).toEqual([]);
    expect(r.soon.map((x) => x.id)).toEqual(["c"]);
  });
  it("voorlopig staat het standaard uit (privé-borden en nieuwe teams); Altijd zet het toch aan", () => {
    expect(DEFAULT_TEAM_MAIL.on).toBe(false);
    const dflt = { ...base, ruleOf: () => DEFAULT_TEAM_MAIL };
    expect(mailDue([t("a", TODAY), t("b", "2026-12-03")], dflt).today).toEqual([]);
    const r = mailDue([t("a", TODAY), t("b", "2026-12-03")], { ...dflt, deadlineMail: "aan" });
    expect([...r.today, ...r.soon].map((x) => x.id)).toEqual(["a", "b"]);
  });
  it("to-do's alleen met herinneringen per mail; dan krijgen items ook de dag ervoor", () => {
    const tasks = [t("todo", TODAY, "todo"), t("item", "2026-12-01")];
    expect(mailDue(tasks, base).today).toEqual([]);
    const r = mailDue(tasks, { ...base, reminderEmail: true });
    expect([...r.today, ...r.tomorrow].map((x) => x.id)).toEqual(["todo", "item"]);
  });
  it("team uit, eigen keuze, stil bord", () => {
    const off = { ...base, ruleOf: () => ({ on: false, days: 3 }) };
    expect(mailDue([t("a", TODAY)], off).today).toEqual([]);
    expect(mailDue([t("a", TODAY)], { ...off, deadlineMail: "aan" }).today).toHaveLength(1);
    expect(mailDue([t("a", TODAY)], { ...base, deadlineMail: "uit", reminderEmail: true }).today).toEqual([]);
    expect(mailDue([t("a", TODAY)], { ...base, muted: new Set(["bord"]) }).today).toEqual([]);
    expect(mailDue([t("a", "2026-12-01")], { ...base, ruleOf: () => ({ on: true, days: 1 }) }).soon).toEqual([]);
    expect(mailDue([t("a", "2026-12-01")], { ...base, ruleOf: () => ({ on: true, days: 1 }) }).tomorrow).toHaveLength(1);
  });
  it("de mail noemt het bord met een afmeldlink", () => {
    const m = reminderMail({ name: "Ann de Vries", today: TODAY, due: { today: [t("a", TODAY)], tomorrow: [], soon: [t("b", "2026-12-03")] }, boards: [{ id: "x1", title: "Campagnes" }], appUrl: "https://hb.test" });
    expect(m.subject).toBe("2 deadlines komen eraan");
    expect(m.text).toContain("Geen mails meer over Campagnes: https://hb.test/mail/stil/x1");
    expect(m.text).toContain("https://hb.test/mijn-werk?item=a");
    expect(m.html).toContain("Goedemorgen Ann");
  });
});

describe("deadlinemails: versturen", () => {
  const stamp = Date.now();
  const mk = async (name: string): Promise<CurrentUser> => {
    const u = await upsertUserFromLogin({ entraOid: `dm-${name}-${stamp}`, email: `dm-${name}-${stamp}@test.local`, name: `${name} ${stamp}` });
    return { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
  };
  let lead: CurrentUser, ann: CurrentUser, bob: CurrentUser, cas: CurrentUser, dirk: CurrentUser;
  let onSpace: string, offSpace: string, boardOn: string, boardOff: string;

  const addItem = async (board: string, who: CurrentUser, title: string, day: string) => {
    const schema = (await getDatabase(lead, board)).schema;
    const owner = schema.properties.find((p) => p.type === "person")!;
    const due = schema.properties.find((p) => p.type === "date")!;
    await createRow(lead, board, { title, props: { [owner.id]: [who.id], [due.id]: { start: day } } });
  };

  beforeAll(async () => {
    [lead, ann, bob, cas, dirk] = await Promise.all(["Lead", "Ann", "Bob", "Cas", "Dirk"].map(mk));
    onSpace = (await createSharedSpace(lead, `Team aan ${stamp}`)).id;
    offSpace = (await createSharedSpace(lead, `Team uit ${stamp}`)).id;
    for (const s of [onSpace, offSpace]) for (const u of [ann, bob, cas, dirk]) await setSharedSpaceMember(lead, s, u.id, "edit");
    boardOn = (await createDatabase(lead, { spaceId: onSpace }, { title: `Campagnes ${stamp}`, template: "bord" })).id;
    boardOff = (await createDatabase(lead, { spaceId: offSpace }, { title: `Intern ${stamp}`, template: "bord" })).id;
    // Een nieuw team staat uit; de teamlead zet dit team aan en laat het andere uit.
    expect((await getSharedSpace(lead, offSpace)).space.deadlineMail).toBe(false);
    await setTeamDeadlineMail(lead, onSpace, { on: true });
    // 3 dagen na maandag 30 november.
    for (const u of [ann, bob, cas]) await addItem(boardOn, u, `Banner ${u.name}`, "2026-12-03");
    await addItem(boardOff, dirk, "Intern werk", TODAY);
    await addItem(boardOff, ann, "Ook intern", TODAY);
    await setBoardMailMuted(bob, boardOn, true);
    await db.update(users).set({ deadlineMail: "uit" }).where(eq(users.id, cas.id));
    await db.update(users).set({ deadlineMail: "aan" }).where(eq(users.id, dirk.id));
  });

  it("alleen de eigenaar, volgens de afspraak van het team en de eigen keuze", async () => {
    const sent: { to: string; subject: string; text: string }[] = [];
    await runReminders(new Date("2026-11-30T08:00:00Z"), { send: async (to, m) => void sent.push({ to, ...m }) });
    const to = (u: CurrentUser) => sent.filter((m) => m.to === u.email);
    // Ann: het team staat aan, 3 dagen ervoor. Het item van het team dat mails uit heeft staat er niet in.
    expect(to(ann)).toHaveLength(1);
    expect(to(ann)[0].text).toContain(`Banner ${ann.name}`);
    expect(to(ann)[0].text).not.toContain("Ook intern");
    expect(to(ann)[0].text).toContain(`Geen mails meer over Campagnes ${stamp}`);
    expect(to(bob)).toHaveLength(0); // bord stil gezet
    expect(to(cas)).toHaveLength(0); // zelf uit
    expect(to(dirk)).toHaveLength(1); // zelf altijd, ook al staat het team uit
    expect(to(lead)).toHaveLength(0); // geen eigenaar
  });

  it("neemt ook een deadline met tijd op de laatste dag van het teamvenster mee", async () => {
    await setTeamDeadlineMail(lead, onSpace, { on: true, days: 7 });
    await addItem(boardOn, ann, "Einde venster", "2028-03-26T23:59");
    await addItem(boardOn, ann, "Na venster", "2028-03-27");
    const mails: string[] = [];
    await runReminders(new Date("2028-03-19T09:00:00Z"), {
      send: async (to, m) => { if (to === ann.email) mails.push(m.text); },
    });
    expect(mails).toHaveLength(1);
    expect(mails[0]).toContain("Einde venster");
    expect(mails[0]).not.toContain("Na venster");
  });

  it("teamstandaard alleen door een manager, en zichtbaar in de ruimte", async () => {
    await expect(setTeamDeadlineMail(ann, onSpace, { days: 1 })).rejects.toThrow(/volledige toegang/);
    await expect(setTeamDeadlineMail(lead, onSpace, { days: 4 })).rejects.toThrow(/Kies/);
    expect(await setTeamDeadlineMail(lead, onSpace, { days: 1 })).toEqual({ on: true, days: 1 });
    expect((await getSharedSpace(ann, onSpace)).space).toMatchObject({ deadlineMail: true, deadlineMailDays: 1 });
  });

  it("API: bord stil zetten en weer aan, en de instelling", async () => {
    expect(await runTool(ann, "set_board_mail_muted", { databaseId: boardOn, muted: true })).toEqual({ muted: [{ id: boardOn, title: `Campagnes ${stamp}` }] });
    expect(await listMutedBoards(ann)).toHaveLength(1);
    expect(await runTool(ann, "set_board_mail_muted", { databaseId: boardOn, muted: false })).toEqual({ muted: [] });
    expect(await runTool(ann, "update_settings", { deadlineMail: "uit" })).toMatchObject({ deadlineMail: "uit" });
    expect(await runTool(lead, "set_team_deadline_mail", { spaceId: offSpace, on: true, days: 0 })).toEqual({ on: true, days: 0 });
  });
});
