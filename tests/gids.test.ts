import { describe, expect, it } from "vitest";
import { alsBestaandAccount } from "./bestaand-account";
import { upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { setTourDone, tourDone } from "@/lib/settings";
import { runTool } from "@/lib/api/tools";
import { GIDS_HOE, MONDAY_WOORDEN, RONDLEIDING } from "@/lib/teksten";

/** R4: de gids van Monday naar Homebase en de rondleiding. */

const mk = async (): Promise<CurrentUser> => {
  const u = await upsertUserFromLogin({ entraOid: null, email: `gids-${Date.now()}@test.local`, name: `Gids ${Date.now()}` });
  return { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
};

describe("gids en rondleiding", () => {
  it("de rondleiding: een nieuw account krijgt de kaartjes niet vanzelf (besluit 40); een bestaand account houdt zijn stand, en opnieuw starten kan", async () => {
    const u = await mk();
    expect(await tourDone(u)).toBe(true);
    await alsBestaandAccount(u.id);
    expect(await tourDone(u)).toBe(false);
    await setTourDone(u, true);
    expect(await tourDone(u)).toBe(true);
    await setTourDone(u, false);
    expect(await tourDone(u)).toBe(false);
  });

  it("de gids staat ook in de MCP, met dezelfde woorden", async () => {
    const u = await mk();
    const g = (await runTool(u, "get_guide", {})) as { mondayWords: { monday: string; homebase: string }[]; howTo: unknown[]; phone: string[] };
    expect(g.mondayWords.find((w) => w.monday === "My Work")?.homebase).toBe("Mijn werk");
    expect(g.mondayWords).toHaveLength(MONDAY_WOORDEN.length);
    expect(g.howTo).toHaveLength(GIDS_HOE.length);
    expect(g.phone.join(" ")).toMatch(/beginscherm/);
  });

  it("elke stap van de rondleiding heeft een titel en tekst, en de eerste staat midden in beeld", () => {
    expect(RONDLEIDING[0]!.doel).toBe("");
    for (const s of RONDLEIDING) expect(s.titel.length && s.tekst.length).toBeTruthy();
    expect(new Set(RONDLEIDING.map((s) => s.doel)).size).toBe(RONDLEIDING.length);
  });
});
