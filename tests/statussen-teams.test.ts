import { beforeAll, describe, expect, it } from "vitest";
import { upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { createDatabase, createRow, getDatabase, myTasks } from "@/lib/databases";
import { isFinishedGroup, matches, standardStatusOptions, statusGroupOf, type Row } from "@/lib/db-model";
import { makeDbSchema } from "@/lib/db-templates";
import { getSharedSpace, setSharedSpaceMember, setTeamLead, transferTeamWork } from "@/lib/spaces";
import { createSharedSpace } from "./team-maken";
import { runTool } from "@/lib/api/tools";

const stamp = Date.now();
let esmee: CurrentUser, jeroen: CurrentUser, fay: CurrentUser;
const cu = (u: CurrentUser) => ({ id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email });

beforeAll(async () => {
  esmee = cu(await upsertUserFromLogin({ entraOid: `t-esmee-${stamp}`, email: `t-esmee-${stamp}@test.local`, name: "Esmee" }));
  jeroen = cu(await upsertUserFromLogin({ entraOid: `t-jeroen-${stamp}`, email: `t-jeroen-${stamp}@test.local`, name: "Jeroen" }));
  fay = cu(await upsertUserFromLogin({ entraOid: `t-fay-${stamp}`, email: `t-fay-${stamp}@test.local`, name: "Fay" }));
});

describe("één set statussen met de groep Gesloten (R22, R59)", () => {
  it("de standaardset heeft elke groep, Live telt als klaar en Geannuleerd als gesloten", () => {
    const set = standardStatusOptions();
    expect(set.map((o) => o.group)).toEqual(["todo", "doing", "doing", "doing", "doing", "doing", "doing", "done", "done", "closed"]);
    expect(set.find((o) => o.name === "Live")?.group).toBe("done");
    expect(set.find((o) => o.name === "Geannuleerd")?.group).toBe("closed");
    expect(new Set(set.map((o) => o.id)).size).toBe(set.length);
    expect(standardStatusOptions()[0].id).not.toBe(set[0].id);
  });

  it("een nieuw bord krijgt de standaardset", () => {
    const status = makeDbSchema("bord").properties.find((p) => p.type === "status")!;
    expect(status.options!.map((o) => o.name)).toEqual(standardStatusOptions().map((o) => o.name));
  });

  it("gesloten is niet open en niet klaar", () => {
    expect(isFinishedGroup("closed")).toBe(true);
    expect(isFinishedGroup("done")).toBe(true);
    expect(isFinishedGroup("doing")).toBe(false);
    expect(isFinishedGroup(null)).toBe(false);
    const schema = makeDbSchema("bord");
    const status = schema.properties.find((p) => p.type === "status")!;
    const id = (name: string) => status.options!.find((o) => o.name === name)!.id;
    const row = (name: string): Row => ({ id: "r", title: "x", props: { [status.id]: id(name) } }) as unknown as Row;
    const ctx = { today: "2026-12-03", me: "" };
    expect(matches(row("Geannuleerd"), { property: status.id, op: "notDone" }, schema, ctx)).toBe(false);
    expect(matches(row("Geannuleerd"), { property: status.id, op: "done" }, schema, ctx)).toBe(false);
    expect(matches(row("Live"), { property: status.id, op: "done" }, schema, ctx)).toBe(true);
    expect(matches(row("In de maak"), { property: status.id, op: "notDone" }, schema, ctx)).toBe(true);
    expect(matches(row("Geannuleerd"), { property: status.id, op: "inGroup", value: "closed" }, schema, ctx)).toBe(true);
    expect(statusGroupOf(status, id("Geannuleerd"))).toBe("closed");
  });
});

describe("teams met een teamlead (R52)", () => {
  let spaceId: string;
  let boardId: string;
  let owner: string;
  let status: { id: string; open: string; done: string; cancelled: string };

  beforeAll(async () => {
    spaceId = (await createSharedSpace(esmee, "Business Automation")).id;
    await setSharedSpaceMember(esmee, spaceId, jeroen.id, "edit");
    await setSharedSpaceMember(esmee, spaceId, fay.id, "edit");
    boardId = (await createDatabase(esmee, { spaceId }, { title: "Taken", template: "bord" })).id;
    const schema = (await getDatabase(esmee, boardId)).schema;
    owner = schema.properties.find((p) => p.type === "person")!.id;
    const s = schema.properties.find((p) => p.type === "status")!;
    const opt = (n: string) => s.options!.find((o) => o.name === n)!.id;
    status = { id: s.id, open: opt("In de maak"), done: opt("Volledig afgerond"), cancelled: opt("Geannuleerd") };
  });

  it("een teamlead krijgt volledige toegang; minder rechten = geen teamlead meer", async () => {
    await setTeamLead(esmee, spaceId, jeroen.id, true);
    let space = await getSharedSpace(jeroen, spaceId);
    expect(space.isLead).toBe(true);
    expect(space.canManage).toBe(true);
    expect(space.members.find((m) => m.id === jeroen.id)).toMatchObject({ role: "lead", level: "full" });
    await setSharedSpaceMember(esmee, spaceId, jeroen.id, "edit");
    space = await getSharedSpace(jeroen, spaceId);
    expect(space.isLead).toBe(false);
    expect(space.members.find((m) => m.id === jeroen.id)?.role).toBe("member");
  });

  it("een gewoon lid kan geen teamlead aanwijzen en geen werk overdragen", async () => {
    await expect(setTeamLead(fay, spaceId, fay.id, true)).rejects.toThrow(/volledige toegang/);
    await expect(transferTeamWork(fay, spaceId, jeroen.id, fay.id)).rejects.toThrow(/volledige toegang/);
  });

  it("werk overdragen: open items gaan over, klaar en geannuleerd blijven staan", async () => {
    await setTeamLead(esmee, spaceId, esmee.id, true);
    const open = await createRow(esmee, boardId, { title: "Koppeling bouwen", props: { [owner]: [jeroen.id, fay.id], [status.id]: status.open } });
    const done = await createRow(esmee, boardId, { title: "Oude taak", props: { [owner]: [jeroen.id], [status.id]: status.done } });
    const cancelled = await createRow(esmee, boardId, { title: "Vervallen", props: { [owner]: [jeroen.id], [status.id]: status.cancelled } });

    // Geannuleerd en klaar staan niet in Mijn werk.
    const before = (await myTasks(jeroen)).map((t) => t.id);
    expect(before).toContain(open.id);
    expect(before).not.toContain(done.id);
    expect(before).not.toContain(cancelled.id);

    const r = await transferTeamWork(esmee, spaceId, jeroen.id, fay.id);
    expect(r).toEqual({ moved: 1, skipped: 2 });
    const rows = (await getDatabase(esmee, boardId)).rows;
    // Fay stond er al in: geen dubbele naam.
    expect(rows.find((x) => x.id === open.id)!.props[owner]).toEqual([fay.id]);
    expect(rows.find((x) => x.id === done.id)!.props[owner]).toEqual([jeroen.id]);
    expect((await myTasks(jeroen)).map((t) => t.id)).not.toContain(open.id);
    expect((await myTasks(fay)).map((t) => t.id)).toContain(open.id);
  });

  it("alleen naar een lid van de ruimte", async () => {
    const outsider = cu(await upsertUserFromLogin({ entraOid: `t-out-${stamp}`, email: `t-out-${stamp}@test.local`, name: "Buiten" }));
    await expect(transferTeamWork(esmee, spaceId, fay.id, outsider.id)).rejects.toThrow(/lid zijn/);
  });

  it("via de API: set_team_lead en transfer_team_work", async () => {
    await runTool(esmee, "set_team_lead", { spaceId, person: fay.email, lead: true });
    const space = (await runTool(esmee, "get_shared_space", { spaceId })) as { members: { id: string; role: string }[] };
    expect(space.members.find((m) => m.id === fay.id)?.role).toBe("lead");
    const r = (await runTool(fay, "transfer_team_work", { spaceId, from: fay.email, to: jeroen.email })) as { moved: number };
    expect(r.moved).toBe(1);
  });
});
