import { describe, expect, it } from "vitest";
import { addChoice, COLUMN_CHOICES, dueState, findColumnChoices, freeName } from "@/components/board/board-model";
import type { DbSchema } from "@/lib/db-model";
import { statusDueProperty } from "@/lib/notes-model";

/** Plan 2.3: de kolomkiezer van een bord. */
const board = {
  properties: [
    { id: "g", name: "Groep", type: "select", options: [{ id: "x", name: "Deze week", color: "blue" }] },
    { id: "lt", name: "Looptijd", type: "date" },
  ],
  views: [],
  board: { groupProperty: "g" },
} as unknown as DbSchema;
const choice = (key: string) => COLUMN_CHOICES.find((c) => c.key === key)!;

describe("kolomkiezer", () => {
  it("vindt kolommen op naam, uitleg en Monday-naam", () => {
    expect(findColumnChoices("").length).toBe(COLUMN_CHOICES.length);
    expect(findColumnChoices("mirror").map((c) => c.key)).toEqual(["rollup"]);
    expect(findColumnChoices("connect").map((c) => c.key)).toEqual(["relation"]);
    expect(findColumnChoices("dropdown").map((c) => c.key)).toContain("multiSelect");
    expect(findColumnChoices("bestaatniet")).toEqual([]);
  });

  it("Prioriteit krijgt Kritiek, Hoog, Middel en Laag", () => {
    const next = addChoice(board, choice("priority"));
    const prio = next.properties.at(-1)!;
    expect(prio).toMatchObject({ name: "Prioriteit", type: "select" });
    expect(prio.options?.map((o) => o.name)).toEqual(["Kritiek", "Hoog", "Middel", "Laag"]);
  });

  it("Deadline met status maakt de nieuwe datum de deadline van het bord, ook naast een looptijd", () => {
    expect(statusDueProperty(board)?.id).toBe("lt");
    const next = addChoice(board, choice("deadlineStatus"), "item");
    const added = next.properties.slice(2);
    expect(added.map((p) => [p.name, p.type, p.level])).toEqual([["Status", "status", "item"], ["Deadline", "date", "item"]]);
    expect(next.board?.dueProperty).toBe(added[1].id);
    expect(statusDueProperty(next)?.id).toBe(added[1].id);
    // Nog een keer: geen tweede status, wel "Deadline 2".
    const again = addChoice(next, choice("deadlineStatus"), "item");
    expect(again.properties.slice(4).map((p) => p.name)).toEqual(["Deadline 2"]);
  });

  it("geeft een vrije naam", () => {
    expect(freeName(board, "Datum")).toBe("Datum");
    expect(freeName(board, "Looptijd")).toBe("Looptijd 2");
  });

  it("deadlinecel: rood als verlopen en niet klaar, vinkje als klaar", () => {
    const today = "2026-12-04";
    expect(dueState({ start: "2026-12-03" }, "doing", today)).toBe("late");
    expect(dueState({ start: "2026-12-03" }, null, today)).toBe("late");
    expect(dueState({ start: "2026-12-04" }, "todo", today)).toBeNull();
    expect(dueState({ start: "2026-12-01", end: "2026-12-10" }, "doing", today)).toBeNull();
    expect(dueState({ start: "2026-12-03" }, "done", today)).toBe("done");
    expect(dueState({ start: "2026-12-03" }, "closed", today)).toBeNull();
    expect(dueState(null, "doing", today)).toBeNull();
  });
});
