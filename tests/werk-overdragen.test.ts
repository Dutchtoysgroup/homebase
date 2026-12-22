import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { boardAutomations, users } from "@/db/schema";
import { upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { createDatabase, createRow, getDatabase } from "@/lib/databases";
import { setSharedSpaceMember } from "@/lib/spaces";
import { createSharedSpace } from "./team-maken";
import { saveAutomation } from "@/lib/automations";
import { setReminder } from "@/lib/reminders";
import { boardOwnerInfo } from "@/lib/board-owner";
import { describeResult, offboardingPreview, transferAllWork } from "@/lib/offboarding";
import { listActivity } from "@/lib/activity";
import { runTool } from "@/lib/api/tools";
import type { DbSchema } from "@/lib/db-model";

/** R37: Werk overdragen bij vertrek, in één keer. */

const stamp = Date.now();
const cu = async (name: string, admin = false): Promise<CurrentUser> => {
  const u = await upsertUserFromLogin({ entraOid: null, email: `vtr-${name}-${stamp}@test.local`, name });
  if (admin) await db.update(users).set({ isAdmin: true }).where(eq(users.id, u.id));
  return { id: u.id, isAdmin: admin, active: u.active, name: u.name, email: u.email };
};
let lead: CurrentUser, leaver: CurrentUser, next: CurrentUser, outsider: CurrentUser, admin: CurrentUser, member: CurrentUser;
let team: string, other: string, board: string, otherBoard: string, schema: DbSchema;
let c: { eigenaar: string; status: string };
let otherPerson: string;
let s: { bezig: string; klaar: string };

beforeAll(async () => {
  [lead, leaver, next, outsider, admin, member] = await Promise.all([cu("Lead"), cu("Vera"), cu("Olaf"), cu("Buiten"), cu("Beheer", true), cu("Lid")]);
  team = (await createSharedSpace(lead, `Marketing ${stamp}`)).id;
  for (const [u, l] of [[leaver, "edit"], [next, "edit"], [member, "edit"]] as const) await setSharedSpaceMember(lead, team, u.id, l);
  // Een tweede team waar de lead niet in zit, wel de vertrekker.
  other = (await createSharedSpace(leaver, `Sales ${stamp}`)).id;
  otherBoard = (await createDatabase(leaver, { spaceId: other }, { title: "Leads", template: "bord" })).id;

  board = (await createDatabase(leaver, { spaceId: team }, { title: "Campagnes", template: "bord" })).id;
  schema = (await getDatabase(leaver, board)).schema;
  const eigenaar = schema.properties.find((p) => p.type === "person")!;
  const status = schema.properties.find((p) => p.type === "status")!;
  c = { eigenaar: eigenaar.id, status: status.id };
  const opt = (name: string) => status.options!.find((o) => o.name === name)!.id;
  s = { bezig: opt("In de maak"), klaar: opt("Volledig afgerond") };
  const open = await createRow(leaver, board, { title: "Zomeractie", props: { [c.eigenaar]: [leaver.id, member.id], [c.status]: s.bezig } });
  await createRow(leaver, board, { title: "Winteractie", props: { [c.eigenaar]: [leaver.id], [c.status]: s.klaar } });
  otherPerson = (await getDatabase(leaver, otherBoard)).schema.properties.find((p) => p.type === "person")!.id;
  await createRow(leaver, otherBoard, { title: "Bel klant", props: { [otherPerson]: [leaver.id] } });
  await saveAutomation(leaver, board, { name: "Klaar melden", trigger: { type: "columnChanged", column: c.status, to: s.klaar }, actions: [{ type: "notify", to: { users: [leaver.id], columns: [] }, message: "Klaar" }] });
  await setReminder(leaver, open.id, "2030-01-01");
});

describe("werk overdragen (teamlead)", () => {
  it("vooraf: wat gaat mee en wat blijft privé, alleen in je eigen ruimte", async () => {
    const p = await offboardingPreview(lead, leaver.id);
    expect(p.spaces.map((x) => x.id)).toEqual([team]);
    expect(p.openItems).toBe(1);
    expect(p.automations.map((a) => a.name)).toEqual(["Klaar melden"]);
    expect(p.boards.map((b) => b.title)).toEqual(["Campagnes"]);
    expect(p.privateReminders).toBe(1);
    expect(p).not.toHaveProperty("privatePages");
    await expect(offboardingPreview(member, leaver.id)).rejects.toThrow(/beheert geen/);
    await expect(offboardingPreview(lead, leaver.id, { spaceId: other })).rejects.toThrow();
  });

  it("een teamlead mag de privé-ruimte niet verhuizen of het account uitzetten", async () => {
    await expect(transferAllWork(lead, { fromUserId: leaver.id, toUserId: next.id, deactivate: true })).rejects.toThrow(/beheerders/);
  });

  it("in één keer: items, automatiseringen en bordeigenaar; klaar werk blijft staan", async () => {
    const r = await transferAllWork(lead, { fromUserId: leaver.id, toUserId: next.id });
    expect(r.items).toEqual({ moved: 1, skipped: 1, notAllowed: 0 });
    expect(r.automations.moved).toBe(1);
    expect(r.boards.moved).toBe(1);
    const rows = (await getDatabase(lead, board)).rows;
    expect(rows.find((x) => x.title === "Zomeractie")!.props[c.eigenaar]).toEqual([next.id, member.id]);
    expect(rows.find((x) => x.title === "Winteractie")!.props[c.eigenaar]).toEqual([leaver.id]);
    const [auto] = await db.select().from(boardAutomations).where(eq(boardAutomations.pageId, board));
    expect(auto!.createdBy).toBe(next.id);
    expect((await boardOwnerInfo(lead, board)).ownerId).toBe(next.id);
    // Het werk in het andere team blijft liggen: daar is de lead geen beheerder.
    expect((await getDatabase(leaver, otherBoard)).rows[0]!.props[otherPerson]).toEqual([leaver.id]);
    const log = await listActivity(lead, { databaseId: board });
    expect(log.some((e) => e.via === "Werk overdragen")).toBe(true);
    expect(describeResult(r, "Olaf")[0]).toBe("1 open item op naam van Olaf.");
  });

  it("een opvolger die het bord niet mag bewerken, krijgt niets van dat bord", async () => {
    const r = await transferAllWork(lead, { fromUserId: member.id, toUserId: outsider.id });
    expect(r.items.moved).toBe(0);
    expect(r.items.notAllowed).toBe(1);
  });
});

describe("werk overdragen (beheerder)", () => {
  it("over alle teamruimtes, ook waar de beheerder geen lid is, en account uitzetten", async () => {
    await setSharedSpaceMember(leaver, other, next.id, "edit");
    const p = await offboardingPreview(admin, leaver.id);
    expect(p.spaces.map((x) => x.id)).toEqual(expect.arrayContaining([team, other]));
    expect(p).not.toHaveProperty("privatePages"); // de privé-ruimte telt nooit mee
    const r = (await runTool(admin, "transfer_work_on_leaving", { from: leaver.id, to: next.email, deactivate: true })) as { items: { moved: number }; boards: { moved: number }; deactivated: boolean; lines: string[] };
    expect(r.items.moved).toBe(1);
    expect(r.boards.moved).toBe(1);
    expect(r.deactivated).toBe(true);
    expect(r.lines.at(-1)).toBe("Het account staat uit.");
    expect((await boardOwnerInfo(next, otherBoard)).ownerId).toBe(next.id);
    expect((await getDatabase(next, otherBoard)).rows[0]!.props[otherPerson]).toEqual([next.id]);
  });
});
