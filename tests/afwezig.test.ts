import { beforeAll, describe, expect, it } from "vitest";
import { upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { createDatabase, createRow, getDatabase } from "@/lib/databases";
import { setBoardRule } from "@/lib/boards";
import { runReminders } from "@/lib/digest";
import { getAway, setAway } from "@/lib/away";
import { awayLabel } from "@/lib/away-model";
import { setSharedSpaceMember, setTeamDeadlineMail } from "@/lib/spaces";
import { createSharedSpace } from "./team-maken";
import { runTool } from "@/lib/api/tools";

/** R39: afwezig tot, met een vervanger die de deadlinemails ook krijgt. */

const stamp = Date.now();
const mk = async (name: string): Promise<CurrentUser> => {
  const u = await upsertUserFromLogin({ entraOid: null, email: `afw-${name}-${stamp}@test.local`, name: `${name} ${stamp}` });
  return { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
};
let lead: CurrentUser, ann: CurrentUser, stef: CurrentUser, buiten: CurrentUser, bord: string;

beforeAll(async () => {
  [lead, ann, stef, buiten] = await Promise.all(["Lead", "Ann", "Stef", "Buiten"].map(mk));
  const space = (await createSharedSpace(lead, `Afwezig ${stamp}`)).id;
  for (const u of [ann, stef]) await setSharedSpaceMember(lead, space, u.id, "edit");
  await setTeamDeadlineMail(lead, space, { on: true });
  bord = (await createDatabase(lead, { spaceId: space }, { title: `Campagnes ${stamp}`, template: "bord" })).id;
  const schema = (await getDatabase(lead, bord)).schema;
  const owner = schema.properties.find((p) => p.type === "person")!;
  const due = schema.properties.find((p) => p.type === "date")!;
  const group = schema.properties.find((p) => p.id === schema.board!.groupProperty)!;
  const [open, gesloten] = group.options!;
  await setBoardRule(lead, bord, { targetType: "group", targetId: gesloten.id, viewers: [ann.id], editors: null });
  for (const [title, day, id] of [
    [`Banner ${stamp}`, "2026-12-03", open.id],
    [`Vandaag ${stamp}`, "2026-11-30", open.id],
    [`Verborgen ${stamp}`, "2026-11-30", gesloten.id],
  ]) {
    await createRow(lead, bord, { title, props: { [group.id]: id, [owner.id]: [ann.id], [due.id]: { start: day } } });
  }
});

describe("afwezig", () => {
  it("label", () => {
    expect(awayLabel("2026-12-15", "2026-12-04")).toBe("afwezig tot 15 dec");
    expect(awayLabel("2027-01-08", "2026-12-04")).toBe("afwezig tot 8 jan 2027");
  });

  it("instellen, controleren en weer aanwezig", async () => {
    expect(await getAway(ann)).toEqual({ awayUntil: null, standIn: null });
    await expect(setAway(ann, { standInId: ann.id })).rejects.toThrow(/jezelf/);
    await expect(setAway(ann, { awayUntil: "morgen" })).rejects.toThrow(/datum/);
    expect(await setAway(ann, { awayUntil: "2099-01-10", standInId: stef.id })).toEqual({ awayUntil: "2099-01-10", standIn: { id: stef.id, name: stef.name } });
    // Een dag in het verleden telt niet als afwezig.
    expect((await setAway(ann, { awayUntil: "2020-01-01" })).awayUntil).toBeNull();
  });

  it("het personenveld weet wie afwezig is", async () => {
    await setAway(ann, { awayUntil: "2099-01-10" });
    const people = (await getDatabase(lead, bord)).people;
    expect(people.find((p) => p.id === ann.id)?.awayUntil).toBe("2099-01-10");
    expect(people.find((p) => p.id === stef.id)?.awayUntil).toBeNull();
  });

  it("de vervanger krijgt de deadlinemail over items die die mag zien", async () => {
    await setAway(ann, { awayUntil: "2099-01-10", standInId: stef.id });
    const sent: { to: string; subject: string; text: string }[] = [];
    const send = async (to: string, m: { subject: string; text: string }) => void sent.push({ to, ...m });
    await runReminders(new Date("2026-11-30T08:00:00Z"), { send });
    const toStef = sent.filter((m) => m.to === stef.email);
    expect(toStef).toHaveLength(1);
    expect(toStef[0].subject).toBe(`Deadlines van Ann`);
    expect(toStef[0].text).toContain(`Banner ${stamp}`);
    expect(toStef[0].text).toContain(`Vandaag ${stamp}`);
    expect(toStef[0].text).not.toContain(`Verborgen ${stamp}`);
    expect(sent.find((m) => m.to === ann.email)?.text).toContain(`Verborgen ${stamp}`);
    expect(toStef[0].text).toContain("vervanger");
    // Eén keer per dag.
    sent.length = 0;
    await runReminders(new Date("2026-11-30T09:00:00Z"), { send });
    expect(sent.filter((m) => m.to === stef.email)).toHaveLength(0);

    // Een vervanger zonder toegang tot het bord krijgt niets.
    await setAway(ann, { standInId: buiten.id });
    sent.length = 0;
    await runReminders(new Date("2026-11-30T10:00:00Z"), { send });
    expect(sent.filter((m) => m.to === buiten.email)).toHaveLength(0);
  });

  it("API: set_away, get_away en list_colleagues", async () => {
    expect(await runTool(ann, "set_away", { awayUntil: "2099-02-01", standInId: stef.id })).toMatchObject({ awayUntil: "2099-02-01" });
    expect(await runTool(ann, "get_away", {})).toMatchObject({ standIn: { id: stef.id } });
    const list = (await runTool(stef, "list_colleagues", {})) as { id: string; awayUntil: string | null }[];
    expect(list.find((c) => c.id === ann.id)?.awayUntil).toBe("2099-02-01");
    expect(await runTool(ann, "set_away", { awayUntil: null })).toMatchObject({ awayUntil: null });
  });
});
