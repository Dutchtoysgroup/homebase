import { describe, expect, it } from "vitest";
import { packBoard, unpackBoard } from "@/lib/board-transfer";
import type { DatabaseData } from "@/lib/databases";
import type { Props, Row } from "@/lib/db-model";

function board(count: number): DatabaseData {
  const columns: Props[] = [
    { status: "a", bedrag: 0, datum: { start: "2026-12-01", end: "2026-12-04" }, leeg: null },
    { bedrag: 42.5, status: "b", klaar: false, tekst: "$1", labels: ["a", "b"] },
    { ouder: ["item-1"], wie: [], klaar: true },
    {},
    { 'a,"b': "é", c: "Een regel\nen nog een" },
    { a: "waarde", '"b,c': "💡" },
    Object.fromEntries([["__proto__", "naam"], ["constructor", "tekst"]]),
  ];
  const createdAt = "2026-12-03T02:03:04.017Z";
  const rows = Array.from({ length: count }, (_, i): Row => ({
    id: `item-${i}`, title: `Voorbeeld </script> & "${i}"`, position: i * 0.125,
    props: columns[i % columns.length]!, createdAt, updatedAt: i % 2 ? createdAt : "2026-12-12T13:14:15.999Z",
    createdBy: i % 2 ? "u1" : null, updatedBy: i % 3 ? null : "u2",
  }));
  return {
    id: "bord", title: "Test", schema: { properties: [], views: [] }, rows, canEdit: true,
    people: [], related: {}, canEditSchema: false, canManage: false, commentCounts: { "item-1": 3 },
  };
}

describe("Eerste weergave van een bord", () => {
  it("herstelt ook lege en anders geordende velden, nulwaarden, auteurs en subitems exact", () => {
    const data = board(1300);
    const original = structuredClone(data);
    const packed = packBoard(data);
    expect(typeof packed.rows).toBe("string");
    expect(packed.rows.length).toBeLessThan(JSON.stringify(data.rows).length);
    expect(unpackBoard(JSON.parse(JSON.stringify(packed)))).toStrictEqual(original);
    expect(data).toStrictEqual(original);
  });

  it("laat een klein of onvolledig bord in zijn bestaande vorm", () => {
    const small = board(12);
    expect(packBoard(small)).toBe(small);
    expect(unpackBoard(small)).toBe(small);
    const data = board(101);
    delete data.rows[100]!.updatedBy;
    expect(packBoard(data)).toBe(data);
  });
});
