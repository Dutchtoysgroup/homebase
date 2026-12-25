import { describe, expect, it } from "vitest";
import { canMove, maxLevel, resolveAccess, type AccessInput } from "../src/lib/permissions";

const fay = { id: "fay", isAdmin: false, active: true };
const nikita = { id: "nikita", isAdmin: false, active: true };
const beheerder = { id: "admin", isAdmin: true, active: true };

const privateOfFay = { kind: "private" as const, ownerId: "fay" };
const team = { kind: "team" as const, ownerId: null };

function input(partial: Partial<AccessInput>): AccessInput {
  return { user: fay, space: privateOfFay, membership: null, grants: [], ...partial };
}

describe("resolveAccess", () => {
  it("geeft de eigenaar volledige rechten in de eigen privé-ruimte", () => {
    expect(resolveAccess(input({}))).toEqual({ level: "full" });
  });

  it("geeft een collega geen toegang tot andermans privé-ruimte", () => {
    expect(resolveAccess(input({ user: nikita }))).toEqual({ level: "none" });
  });

  it("geeft een collega toegang via een gedeelde (boven)liggende pagina", () => {
    expect(resolveAccess(input({ user: nikita, grants: ["comment"] })).level).toBe("comment");
    expect(resolveAccess(input({ user: nikita, grants: ["read", "edit"] })).level).toBe("edit");
  });

  it("gebruikt in een teamruimte het niveau van het lidmaatschap", () => {
    expect(resolveAccess(input({ user: nikita, space: team, membership: "edit" })).level).toBe("edit");
    expect(resolveAccess(input({ user: nikita, space: team, membership: null })).level).toBe("none");
  });

  it("neemt het hoogste niveau van lidmaatschap en gedeelde rechten", () => {
    expect(resolveAccess(input({ user: nikita, space: team, membership: "read", grants: ["full"] })).level).toBe("full");
  });

  it("geeft een beheerder geen toegang tot andermans privé-ruimte", () => {
    expect(resolveAccess(input({ user: beheerder }))).toEqual({ level: "none" });
  });

  it("geeft een beheerder in een teamruimte alleen zijn eigen lidmaatschap", () => {
    expect(resolveAccess(input({ user: beheerder, space: team, membership: "edit" }))).toEqual({ level: "edit" });
    expect(resolveAccess(input({ user: beheerder, space: team, membership: null }))).toEqual({ level: "none" });
  });

  it("geeft een gedeactiveerde gebruiker nergens toegang, ook niet als eigenaar of beheerder", () => {
    expect(resolveAccess(input({ user: { ...fay, active: false } })).level).toBe("none");
    expect(resolveAccess(input({ user: { ...beheerder, active: false } })).level).toBe("none");
  });
});

describe("maxLevel", () => {
  it("negeert lege waarden", () => {
    expect(maxLevel(null, undefined, "read")).toBe("read");
    expect(maxLevel()).toBe("none");
  });
});

describe("canMove", () => {
  it("vereist volledige rechten op de pagina en bewerkrechten op de bestemming", () => {
    expect(canMove({ pageLevel: "full", targetLevel: "edit", targetIsDescendant: false })).toBe(true);
    expect(canMove({ pageLevel: "edit", targetLevel: "edit", targetIsDescendant: false })).toBe(false);
    expect(canMove({ pageLevel: "full", targetLevel: "comment", targetIsDescendant: false })).toBe(false);
  });

  it("weigert een pagina onder zijn eigen subpagina te zetten", () => {
    expect(canMove({ pageLevel: "full", targetLevel: "full", targetIsDescendant: true })).toBe(false);
  });
});
