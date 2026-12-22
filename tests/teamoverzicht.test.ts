import { beforeAll, describe, expect, it } from "vitest";
import { AccessError, ensurePrivateSpace, sharePageWithTeam, unsharePageWithTeam, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { createDatabase, createRow, getDatabase } from "@/lib/databases";
import { setSharedSpaceMember } from "@/lib/spaces";
import { createSharedSpace } from "./team-maken";
import { teamOverview } from "@/lib/team-overview";
import { runTool } from "@/lib/api/tools";
import { addDays, dayKey, type DbSchema } from "@/lib/db-model";

/** V3: teamoverzicht, alleen over gedeelde borden en met de rechten van wie kijkt. */

const stamp = Date.now();
const mk = async (tag: string, isAdmin = false): Promise<CurrentUser> => {
  const u = await upsertUserFromLogin({ entraOid: `tov-${tag}-${stamp}`, email: `tov-${tag}-${stamp}@test.local`, name: `${tag[0]!.toUpperCase()}${tag.slice(1)} Tov` });
  return { id: u.id, isAdmin, active: true, name: u.name, email: u.email };
};

async function board(user: CurrentUser, spaceId: string, title: string) {
  const id = (await createDatabase(user, { spaceId }, { title, template: "bord" })).id;
  const s = (await getDatabase(user, id)).schema as DbSchema;
  const owner = s.properties.find((p) => p.type === "person" && p.level !== "subitem")!.id;
  const due = s.board?.dueProperty ?? s.properties.find((p) => p.type === "date" && p.level !== "subitem")!.id;
  return { id, owner, due };
}

let liv: CurrentUser, noa: CurrentUser, buiten: CurrentUser, beheerder: CurrentUser;
let team: string;
const today = dayKey(new Date());

beforeAll(async () => {
  [liv, noa, buiten, beheerder] = await Promise.all([mk("liv"), mk("noa"), mk("buiten"), mk("beheerder", true)]);
  team = (await createSharedSpace(liv, `Webteam ${stamp}`)).id;
  await setSharedSpaceMember(liv, team, noa.id, "edit");

  // Een bord in het team: één item van Noa te laat, één van Liv zonder datum.
  const a = await board(liv, team, "Website");
  await createRow(liv, a.id, { title: "Banner", props: { [a.owner]: [noa.id], [a.due]: { start: addDays(today, -2) } } });
  await createRow(liv, a.id, { title: "Teksten", props: { [a.owner]: [liv.id] } });
  // Noa's eigen privé-bord: nooit in het teamoverzicht, ook al is Noa lid.
  const b = await board(noa, (await ensurePrivateSpace(noa)).id, "Noa privé");
  await createRow(noa, b.id, { title: "Sollicitatie voorbereiden", props: { [b.owner]: [noa.id], [b.due]: { start: addDays(today, -1) } } });
});

describe("teamoverzicht (V3)", () => {
  it("telt alleen borden van het team, nooit privé-werk van een lid", async () => {
    const o = await teamOverview(noa, team);
    expect(o.boards.map((b) => b.title)).toEqual(["Website"]);
    expect(o.boards[0]).toMatchObject({ open: 2, late: 1, shared: false });
    expect(o.overdue.map((i) => i.title)).toEqual(["Banner"]);
    expect(o.workload.find((r) => r.id === noa.id)).toMatchObject({ open: 1, late: 1 });
    expect(JSON.stringify(o)).not.toContain("Sollicitatie");
  });

  it("een privé-bord dat met het team gedeeld is, telt mee tot het delen stopt", async () => {
    const c = await board(liv, (await ensurePrivateSpace(liv)).id, "Campagne");
    await createRow(liv, c.id, { title: "Mailing", props: { [c.owner]: [noa.id] } });
    await sharePageWithTeam(liv, c.id, team, "edit");
    const shared = await teamOverview(noa, team);
    expect(shared.boards.find((b) => b.title === "Campagne")).toMatchObject({ shared: true, open: 1 });
    expect(shared.workload.find((r) => r.id === noa.id)?.open).toBe(2);
    await unsharePageWithTeam(liv, c.id, team);
    expect((await teamOverview(noa, team)).boards.map((b) => b.title)).not.toContain("Campagne");
  });

  it("alleen voor leden: niet voor wie buiten het team staat, ook niet voor een beheerder", async () => {
    await expect(teamOverview(buiten, team)).rejects.toBeInstanceOf(AccessError);
    await expect(teamOverview(beheerder, team)).rejects.toBeInstanceOf(AccessError);
  });

  it("via de MCP op naam", async () => {
    const o = (await runTool(liv, "get_team_overview", { team: `Webteam ${stamp}` })) as Awaited<ReturnType<typeof teamOverview>>;
    expect(o.team.id).toBe(team);
    await expect(runTool(buiten, "get_team_overview", { team: `Webteam ${stamp}` })).rejects.toThrow(/Geen team/);
  });
});
