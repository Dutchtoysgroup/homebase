import { describe, expect, it } from "vitest";
import { packBoard, packRows, unpackBoard, unpackRows } from "@/lib/board-transfer";
import { applyChanges } from "@/lib/live-merge";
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
  it("wisselt gedeelde en unieke tijdstippen zonder de tijd van een andere rij over te nemen", () => {
    const rows = board(500).rows.map((row, i) => {
      const createdAt = new Date(Date.UTC(2026, 11, 31) + Math.floor(i / 10)).toISOString();
      const updatedAt = i % 3 === 0 ? createdAt : new Date(Date.UTC(2027, 0, 1) + i % 27).toISOString();
      return { ...row, createdAt, updatedAt };
    });
    const data = packRows(rows);
    expect(typeof data).toBe("string");
    expect(unpackRows(data)).toStrictEqual(rows);
    rows[299]!.updatedAt = "ongeldig";
    expect(packRows(rows)).toBe(rows);
  });

  it("verwerkt ook grote live wijzigingen, overlap en losse updates van de vorige server", () => {
    const data = unpackBoard(packBoard(board(250)));
    const updates = structuredClone(data.rows.slice(1));
    updates[0]!.title = "Na het openen";
    const packed = packRows(updates);
    expect(typeof packed).toBe("string");
    const change = {
      cursor: "later", rows: unpackRows(packed), removed: ["item-0"], schemaChanged: false,
      total: updates.length, commentCounts: { "item-1": 4 },
    };
    const merged = applyChanges(data, change)!;
    expect(merged.rows).toStrictEqual(updates);
    expect(merged.commentCounts).toEqual({ "item-1": 4 });
    expect(applyChanges(merged, { ...change, rows: unpackRows(updates) })!.rows).toBe(merged.rows);
    const small = updates.slice(0, 3);
    expect(unpackRows(packRows(small))).toBe(small);
  });

  it("hergebruikt de kolomvolgorde alleen bij dezelfde sleutels en laat het prototype ongemoeid", () => {
    const data = board(120);
    for (const [i, row] of data.rows.entries()) {
      row.props = i % 12 === 0 ? { b: i, a: null } : { a: i, b: false };
    }
    data.rows[11].props = Object.fromEntries([["__proto__", ["los"]], ["a", "blijft staan"]]);
    const restored = unpackBoard(packBoard(data)).rows;
    expect(restored).toStrictEqual(data.rows);
    expect(Object.getPrototypeOf(restored[11].props)).toBe(Object.prototype);
    expect(Object.keys(restored[12].props)).toEqual(["b", "a"]);
  });

  it("herstelt ook lege en anders geordende velden, nulwaarden, auteurs en subitems exact", () => {
    const data = board(1300);
    const original = structuredClone(data);
    const packed = packBoard(data);
    expect(typeof packed.rows).toBe("string");
    expect(packed.rows.length).toBeLessThan(JSON.stringify(data.rows).length);
    expect(unpackBoard(JSON.parse(JSON.stringify(packed)))).toStrictEqual(original);
    expect(data).toStrictEqual(original);
  });

  it("pakt grote gekoppelde bronnen ook in bij een klein bord en bewaart de rechten", () => {
    const data = board(2);
    const { rows, schema } = board(1100);
    data.related = {
      a: { id: "a", title: "Andere bron", schema, rows, canCreate: false },
      b: { id: "b", title: "Klein", schema, rows: rows.slice(0, 3), canCreate: true },
    };
    const before = structuredClone(data);
    const packed = packBoard(data);
    expect(packed.rows).toBe(data.rows);
    expect(typeof packed.related.a!.rows).toBe("string");
    expect(packed.related.b).toBe(data.related.b);
    expect(unpackBoard(JSON.parse(JSON.stringify(packed)))).toStrictEqual(before);
    expect(data).toStrictEqual(before);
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
