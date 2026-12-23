import { reasonText } from "@/app/(werkplek)/mijn-werk/DayStart";
import { beforeAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { itemActivity } from "@/db/schema";
import { ensurePrivateSpace, getSidebar, sharePage, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { runTool } from "@/lib/api/tools";
import { localParts } from "@/lib/automation-model";
import { addComment, setResolved } from "@/lib/comments";
import { createDatabase, createRow, getDatabase, myTasks, provisionWorkspace, rescheduleTask, type Task } from "@/lib/databases";
import { setDayPlan } from "@/lib/day-plan";
import { oftenPostponed, openQuestions } from "@/lib/day-proposal";
import { backSince, dayProposal, isParked } from "@/lib/day-proposal-model";
import { addDays } from "@/lib/db-model";
import { zetLab } from "@/lib/labs";
import { addNote } from "@/lib/notes";
import { dayStartState } from "@/lib/ui-prefs";

const NU = "2026-12-22";
const taak = (id: string, x: Partial<Task> = {}): Task => ({
  id, title: id, databaseId: "db", databaseTitle: "Bord", day: null, time: null, statusName: null, statusColor: null, listName: null, listColor: null,
  own: true, source: "notes", canEdit: true, kind: "todo", statusGroup: "todo", groupName: null, parentId: null, parentTitle: null, forItemId: null, forItemTitle: null, ...x,
});
const voorstel = (tasks: Task[], x: Partial<Parameters<typeof dayProposal>[1]> = {}) => dayProposal(tasks, { today: NU, plan: null, ...x });

describe("de regels van het voorstel", () => {
  it("zet collega's die wachten bovenaan en geeft elke taak één keer, met de belangrijkste reden", () => {
    const p = voorstel(
      [
        taak("laat", { day: "2026-12-20" }),
        taak("bezig", { statusGroup: "doing" }),
        taak("gisteren"),
        taak("herinnering", { reminder: `${NU}T09:00` }),
        taak("vandaag", { day: NU, statusGroup: "doing" }),
        taak("vraag", { kind: "item", day: NU }),
      ],
      { plan: { day: "2026-12-21", ids: ["gisteren", "weg"] }, questions: new Map([["vraag", { author: "Kim", at: "2026-12-21T10:00:00Z" }]]) },
    );
    expect(p.items.map((x) => [x.id, x.reason.kind])).toEqual([
      ["vraag", "question"], ["vandaag", "today"], ["herinnering", "reminder"], ["gisteren", "carried"], ["bezig", "doing"],
    ]);
    expect(p.rest).toEqual([{ id: "laat", reason: { kind: "late", day: "2026-12-20" } }]);
    expect(p.late).toEqual(["laat"]);
  });

  it("stelt hoogstens twee te late voor, de nieuwste eerst, en geeft Doorlopen ze allemaal", () => {
    const p = voorstel([taak("a", { day: "2026-11-01" }), taak("b", { day: "2026-12-10" }), taak("c", { day: "2026-12-21" })]);
    expect(p.items.map((x) => x.id)).toEqual(["c", "b"]);
    expect(p.late).toEqual(["a", "b", "c"]);
  });

  it("laat weg wat al op Mijn dag staat en wat je naar later schoof", () => {
    const p = voorstel([taak("plan", { day: NU }), taak("later", { kind: "item", day: "2026-12-20", reminder: "2026-12-23T09:00" })], { plan: { day: NU, ids: ["plan"] } });
    expect(p).toEqual({ items: [], rest: [], late: [] });
  });

  it("haalt 'mee bezig' niet weken naar voren", () => {
    expect(voorstel([taak("ver", { statusGroup: "doing", day: "2027-02-01" })]).items).toEqual([]);
  });

  it("herkent geparkeerd en terug, alleen bij eigen to-do's zonder datum", () => {
    expect(isParked(taak("a", { reminder: "2026-12-28T09:00" }), NU)).toBe(true);
    expect(isParked(taak("a", { reminder: "2026-12-28T09:00", day: "2026-12-30" }), NU)).toBe(false);
    expect(isParked(taak("a", { reminder: "2026-12-28T09:00", kind: "item" }), NU)).toBe(false);
    expect(backSince(taak("a", { reminder: "2026-12-21T09:00" }), NU)).toBe("2026-12-21");
    expect(backSince(taak("a", { reminder: "2026-12-10T09:00" }), NU)).toBeNull();
  });

  it("onthoudt ingeklapt voor altijd en 'vandaag niet' voor één dag", () => {
    expect([dayStartState("klein", NU), dayStartState(NU, NU), dayStartState("2026-12-21", NU), dayStartState(undefined, NU)]).toEqual(["klein", "weg", "open", "open"]);
  });
});

describe("met echte gegevens", () => {
  let ik: CurrentUser, collega: CurrentUser, itemId: string, persoon: string;
  const today = localParts(new Date()).day;
  const account = async (name: string, isAdmin = false): Promise<CurrentUser> => {
    const u = await upsertUserFromLogin({ entraOid: null, email: `${name}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@test.nl`, name });
    const user = { id: u.id, name: u.name, email: u.email, isAdmin, active: true };
    await ensurePrivateSpace(user);
    await provisionWorkspace(user);
    return user;
  };
  const vragen = async () => openQuestions(ik, await myTasks(ik));

  beforeAll(async () => {
    [ik, collega] = [await account("dagstart"), await account("Kim de Vries")];
    const spaceId = (await getSidebar(collega)).privateSpace!.space.id;
    const boardId = (await createDatabase(collega, { spaceId }, { title: "Beurs", template: "bord" })).id;
    persoon = (await getDatabase(collega, boardId)).schema.properties.find((p) => p.type === "person")!.id;
    await sharePage(collega, boardId, ik.id, "edit");
    itemId = (await createRow(collega, boardId, { title: "Stand bouwen", props: { [persoon]: [ik.id] } })).id;
  });

  it("vindt een vraag aan jou tot je antwoordt of het gesprek dicht is", async () => {
    expect((await vragen()).size).toBe(0);
    await addComment(collega, itemId, { body: "Ziet er goed uit." });
    expect((await vragen()).size).toBe(0);
    const eerste = await addComment(collega, itemId, { body: "Lukt dit vandaag?" });
    expect((await vragen()).get(itemId)?.author).toBe("Kim de Vries");
    await setResolved(collega, eerste.id, true);
    expect((await vragen()).size).toBe(0);
    await addComment(collega, itemId, { body: "En de folders?" });
    expect((await vragen()).size).toBe(1);
    await addComment(ik, itemId, { body: "Die komen morgen." });
    expect((await vragen()).size).toBe(0);
  });

  it("telt een vraag aan iemand anders niet mee", async () => {
    await new Promise((r) => setTimeout(r, 10));
    await addComment(collega, itemId, { body: "Weet jij dit?", mentions: [collega.id] });
    expect((await vragen()).size).toBe(0);
  });

  it("merkt op dat je een to-do vier keer doorschoof", async () => {
    const { id } = await addNote(ik, { title: "Declaratie", deadline: addDays(today, -4) });
    // Elke keer schuiven op een ander moment: wijzigingen vlak na elkaar telt het logboek als één.
    const schuif = async (naar: string) => {
      await rescheduleTask(ik, id, naar);
      await db.update(itemActivity).set({ at: sql`${itemActivity.at} - interval '1 day'` }).where(eq(itemActivity.rowId, id));
    };
    for (const n of [-3, -2, -1]) await schuif(addDays(today, n));
    expect(await oftenPostponed(await myTasks(ik))).toEqual([]);
    await schuif(today);
    expect(await oftenPostponed(await myTasks(ik))).toEqual([id]);
  });

  it("geeft het voorstel via de API alleen als Dagstart aan staat, en wijzigt niets", async () => {
    const baas = await account("baas", true);
    await zetLab(baas, "dagstart", { fase: "testers", testers: [] });
    await expect(runTool(ik, "get_day_proposal", {})).rejects.toThrow();
    await zetLab(baas, "dagstart", { fase: "testers", testers: [ik.id] });
    const v = (await runTool(ik, "get_day_proposal", {})) as { items: { title: string; reason: { kind: string } }[] };
    expect(v.items.find((x) => x.title === "Declaratie")?.reason.kind).toBe("today");
    expect((await runTool(ik, "get_day_plan", {})) as { items: unknown[] }).toMatchObject({ items: [] });
    await setDayPlan(ik, (await myTasks(ik)).map((t) => t.id));
    expect(((await runTool(ik, "get_day_proposal", {})) as { items: unknown[] }).items).toEqual([]);
    await zetLab(baas, "dagstart", { fase: "uit", testers: [] });
  });
});

describe("de reden op de kaart", () => {
  it("zegt wie er wacht en sinds wanneer", () => {
    expect(reasonText({ kind: "question", author: "Kim de Vries", at: "2026-12-18T15:02:00Z" }, "2026-12-22")).toBe("Kim wacht op antwoord (vr 18 dec 16:02)");
    expect(reasonText({ kind: "question", author: "Kim", at: "2026-12-21T09:30:00Z" }, "2026-12-22")).toBe("Kim wacht op antwoord (gisteren 10:30)");
  });
});
