import { describe, expect, it } from "vitest";
import { deadlineDag, isTeLaat, telTeLaat, vandaagNl } from "@/lib/te-laat";
import { countedRow, dueState, dueSummary, groupCounts } from "@/components/board/board-model";
import { boardStats } from "@/lib/board-list-model";
import { NO_LIMITS } from "@/lib/board-model";
import { digestTasks } from "@/lib/digest-model";
import { dbSchemaSchema } from "@/lib/db-validation";
import { myWorkCounts } from "@/lib/my-work-model";
import { deadlinesThisWeek, type WorkItem } from "@/lib/work-blocks";
import type { Task } from "@/lib/databases";

const TODAY = "2026-12-19";

describe("één telregel voor te laat (F7)", () => {
  it("vandaag is de dag in Nederland, ook als de server in een andere tijdzone draait", () => {
    // 23:30 UTC op 18 december is in Amsterdam al 19 december.
    expect(vandaagNl(new Date("2026-12-18T23:30:00Z"))).toBe("2026-12-19");
    expect(vandaagNl(new Date("2026-12-19T22:59:00Z"))).toBe("2026-12-19");
    // Zomertijd: 22:30 UTC op 30 juni is in Amsterdam 1 juli.
    expect(vandaagNl(new Date("2026-06-30T22:30:00Z"))).toBe("2026-07-01");
  });

  it("leest de deadlinedag uit tekst en uit datumwaarden; bij een looptijd telt de einddatum", () => {
    expect(deadlineDag("2026-12-15")).toBe("2026-12-15");
    expect(deadlineDag("2026-12-15T10:00")).toBe("2026-12-15");
    expect(deadlineDag({ start: "2026-12-15" })).toBe("2026-12-15");
    expect(deadlineDag({ start: "2026-12-01", end: "2026-12-24" })).toBe("2026-12-24");
    expect(deadlineDag(null)).toBeNull();
    expect(deadlineDag("")).toBeNull();
    expect(deadlineDag("morgen")).toBeNull();
    expect(deadlineDag(["2026-12-15"])).toBeNull();
  });

  it("te laat = open en de deadline ligt vóór vandaag", () => {
    expect(isTeLaat("2026-12-18", TODAY)).toBe(true);
    expect(isTeLaat("2026-12-19", TODAY)).toBe(false);
    expect(isTeLaat("2026-12-19T08:00", TODAY)).toBe(false);
    expect(isTeLaat("2026-12-20", TODAY)).toBe(false);
    expect(isTeLaat(null, TODAY)).toBe(false);
    expect(isTeLaat({ start: "2026-12-01", end: "2026-12-24" }, TODAY)).toBe(false);
    expect(isTeLaat({ start: "2026-12-01", end: "2026-12-18" }, TODAY)).toBe(true);
  });

  it("een afgerond item is nooit te laat", () => {
    expect(isTeLaat("2026-12-01", TODAY, true)).toBe(false);
    const list = [{ d: "2026-12-01", klaar: false }, { d: "2026-12-02", klaar: true }, { d: "2026-12-30", klaar: false }];
    expect(telTeLaat(list, TODAY, (x) => ({ deadline: x.d, afgerond: x.klaar }))).toBe(1);
  });

  it("de deadlinecel op het bord kleurt met dezelfde regel", () => {
    expect(dueState({ start: "2026-12-18" }, "doing", TODAY)).toBe("late");
    expect(dueState({ start: "2026-12-18" }, "done", TODAY)).toBe("done");
    expect(dueState({ start: "2026-12-18" }, "closed", TODAY)).toBeNull();
    expect(dueState({ start: "2026-12-19T15:00" }, "doing", TODAY)).toBeNull();
  });
});

const board = dbSchemaSchema.parse({
  properties: [
    { id: "g", name: "Groep", type: "select", options: [{ id: "g1", name: "Deze week", color: "blue" }] },
    { id: "s", name: "Status", type: "status", options: [
      { id: "todo", name: "Nog niet gestart", group: "todo", color: "gray" },
      { id: "bezig", name: "In de maak", group: "doing", color: "orange" },
      { id: "klaar", name: "Volledig afgerond", group: "done", color: "green" },
      { id: "stop", name: "Geannuleerd", group: "closed", color: "gray" },
    ] },
    { id: "d", name: "Deadline", type: "date" },
    { id: "e", name: "Eigenaar", type: "person" },
  ],
  views: [{ id: "t", name: "Tabel", type: "table", filters: [], sorts: [] }],
  board: { groupProperty: "g", dueProperty: "d" },
});
const status = board.properties.find((p) => p.id === "s")!;
const row = (s: string | null, start: string | null, end?: string) => ({ props: { g: "g1", s, d: start ? { start, ...(end ? { end } : {}) } : null, e: ["me"] } });
// Zoals in de audit (BO-14): drie open items te laat, één afgerond item met een oude datum, één item later.
const rows = [
  row("bezig", "2026-12-17"),
  row("todo", "2026-12-18"),
  row(null, "2026-12-16"),
  row("klaar", "2026-12-15"),
  row("stop", "2026-12-14"),
  row("bezig", "2026-12-21"),
  row("todo", "2026-12-01", "2026-12-24"),
  row("todo", null),
];

describe("kop en voet van een bordgroep (besluit 26, BO-14)", () => {
  it("de kop telt open en te laat zonder afgeronde en gesloten items", () => {
    expect(groupCounts(rows, status, "d", TODAY)).toEqual({ open: 6, late: 3 });
  });

  it("de voet telt te laat zoals de kop en geeft de eerste en laatste deadline", () => {
    const counted = rows.map((r) => countedRow(r, status, "d"));
    expect(dueSummary(counted, TODAY)).toEqual({ first: "2026-12-14", last: "2026-12-24", late: 3 });
    expect(dueSummary(counted, TODAY)!.late).toBe(groupCounts(rows, status, "d", TODAY).late);
  });

  it("de voet zegt niets zonder deadlines", () => {
    expect(dueSummary([row("todo", null)].map((r) => countedRow(r, status, "d")), TODAY)).toBeNull();
  });

  it("een geplaatst item van een ander bord telt mee in kop en voet (besluit 27)", () => {
    const placed = [{ group: "doing" as const, due: { start: "2026-12-10" } }, { group: "done" as const, due: { start: "2026-12-09" } }];
    expect(groupCounts(rows, status, "d", TODAY, placed)).toEqual({ open: 7, late: 4 });
    // Zonder zichtbare deadlinekolom telt het wel als open, niet als te laat.
    expect(groupCounts(rows, status, undefined, TODAY, placed)).toEqual({ open: 7, late: 0 });
    const counted = [...rows.map((r) => countedRow(r, status, "d")), ...placed];
    expect(dueSummary(counted, TODAY)).toEqual({ first: "2026-12-09", last: "2026-12-24", late: 4 });
  });

  it("het bordenoverzicht telt hetzelfde als de koppen van de groepen", () => {
    const stats = boardStats(board, rows, NO_LIMITS, "me", TODAY);
    expect(stats.late).toBe(groupCounts(rows, status, "d", TODAY).late);
    expect(stats.open).toBe(groupCounts(rows, status, "d", TODAY).open);
  });
});

describe("dezelfde regel buiten het bord", () => {
  const task = (id: string, day: string | null): Task => ({
    id, title: id, databaseId: "db", databaseTitle: "To Do", day, time: null, statusName: null, statusColor: null, listName: null, listColor: null,
    own: true, source: "own", canEdit: true, kind: "todo", statusGroup: null, groupName: null, parentId: null, parentTitle: null, forItemId: null, forItemTitle: null,
  });
  const tasks = [task("a", "2026-12-18"), task("b", "2026-12-19"), task("c", "2026-12-01"), task("d", null)];

  it("Mijn werk, de samenvatting per mail en de werkblokken zeggen hetzelfde", () => {
    expect(myWorkCounts(tasks, TODAY).overdue).toBe(2);
    expect(digestTasks(tasks, TODAY, "2026-12-26").overdue.map((t) => t.id).sort()).toEqual(["a", "c"]);
    const items = tasks.map((t): WorkItem => ({ boardId: "b", boardTitle: "B", rowId: t.id, title: t.id, parentId: null, parentTitle: null, due: t.day, people: ["me"], status: null, open: true }));
    expect(deadlinesThisWeek(items, TODAY, true).overdue.map((i) => i.rowId).sort()).toEqual(["a", "c"]);
  });
});
