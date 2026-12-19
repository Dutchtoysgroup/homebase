import { beforeAll, expect, it } from "vitest";
import { getSidebar, sharePage, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { runTool } from "@/lib/api/tools";
import { getAway, setAway } from "@/lib/away";
import { setBoardRule } from "@/lib/boards";
import { addComment, setResolved } from "@/lib/comments";
import { createDatabase, createRow, getDatabase, updateRow } from "@/lib/databases";
import { dismissReturn, getReturnSummary, pendingReturn } from "@/lib/return-summary";
import { db } from "@/db";
import { itemActivity } from "@/db/schema";

let owner: CurrentUser, reader: CurrentUser, boardId: string, rowId: string, due: string;

beforeAll(async () => {
  const account = (name: string) => {
    const id = "return-" + name + Date.now();
    return upsertUserFromLogin({ entraOid: id, email: id + "@test.local", name });
  };
  owner = await account("Maker");
  reader = await account("Lezer");
  const spaceId = (await getSidebar(owner)).privateSpace!.space.id;
  boardId = (await createDatabase(owner, { spaceId }, { title: "Lente", template: "bord" })).id;
  const { schema } = await getDatabase(owner, boardId);
  due = schema.properties.find(p => p.type === "date")!.id;
  rowId = (await createRow(owner, boardId, { title: "Lancering" })).id;
  await sharePage(owner, boardId, reader.id, "read");
});

it("bewaart het eerste vertrekmoment bij verlengen en toont het na terugkeer tot bijgelezen", async () => {
  await setAway(reader, { awayUntil: "2099-01-01" });
  expect(await pendingReturn(reader)).toBeNull();
  await new Promise(resolve => setTimeout(resolve, 10));
  const before = Date.now();
  await setAway(reader, { awayUntil: "2099-01-02" });
  await setAway(reader, { awayUntil: null });
  expect((await getAway(reader)).awayUntil).toBeNull();
  const start = await pendingReturn(reader);
  expect(start).toBeTruthy();
  expect(Date.parse(start!)).toBeLessThan(before);
  expect(await dismissReturn(reader, new Date(0).toISOString())).toEqual({ dismissed: false });
  expect(await runTool(reader, "dismiss_return_summary", { start })).toEqual({ dismissed: true });
  expect(await pendingReturn(reader)).toBeNull();
});

it("vat tien wijzigingen samen, slaat opgeloste vragen over en volgt actuele groeps- en kolomrechten", async () => {
  const date = (n: number) => ({ start: "2030-01-" + String(n).padStart(2, "0") });
  await db.insert(itemActivity).values(Array.from({ length: 10 }, (_, i) => ({
    rowId, databaseId: boardId, actorId: owner.id, kind: "updated", property: due,
    before: date(1 + i), after: date(2 + i), at: new Date(Date.now() - 15000 + i * 1000),
  })));
  const q = await addComment(owner, rowId, { body: "Kan dit vrijdag?" });
  const old = await addComment(owner, rowId, { body: "Welke kleur?" });
  await addComment(owner, rowId, { body: "Rood?", parentId: old.id });
  await setResolved(owner, old.id, true);
  await addComment(owner, boardId, { body: "Wie is aanwezig?" });
  const summary = await getReturnSummary(reader);
  const items = summary.projects.find(p => p.boardId === boardId)!.items;
  expect(items).toHaveLength(2);
  expect(items.find(r => r.pageId === rowId)?.changes).toMatchObject([
    { kind: "question", commentId: q.id }, { kind: "deadline", from: date(1).start, to: date(11).start },
  ]);
  expect(await runTool(reader, "get_return_summary", { since: summary.day })).toMatchObject({ projects: summary.projects });
  await setBoardRule(owner, boardId, { targetType: "column", targetId: due, viewers: [owner.id], editors: null });
  expect(JSON.stringify(await getReturnSummary(reader))).not.toContain("2030-01-11");
  const { schema } = await getDatabase(owner, boardId);
  const group = schema.properties[0]!;
  await updateRow(owner, rowId, { props: { [group.id]: group.options![1]!.id } });
  await setBoardRule(owner, boardId, { targetType: "group", targetId: group.options![1]!.id, viewers: [owner.id], editors: null });
  expect(JSON.stringify(await getReturnSummary(reader))).not.toContain("Lancering");
});

it("toont alleen het actuele besluit met de reden in de terugblik", async () => {
  const { recordDecision } = await import("@/lib/decisions");
  const c = await addComment(owner, boardId, { body: "Naar juni" });
  const d = await recordDecision(owner, { commentId: c.id, reason: "Drukte" });
  const c2 = await addComment(owner, boardId, { body: "Toch in mei" });
  await recordDecision(owner, { commentId: c2.id, reason: "Extra hulp", replacesId: d.id });
  const changes = (await getReturnSummary(reader)).projects.find(p => p.boardId === boardId)!.items.find(x => x.pageId === boardId)!.changes;
  expect(changes.filter(x => x.kind === "decision")).toMatchObject([{ text: "Toch in mei", reason: "Extra hulp" }]);
});
