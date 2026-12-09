import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { feedback, userActivityDays } from "@/db/schema";
import { upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { createDatabase, createRow } from "@/lib/databases";
import { createSharedSpace } from "@/lib/spaces";
import { forgetRecorded, recordActive, usageStatistics } from "@/lib/usage";
import { dayInNl, fillWeeks, lastWeeks, usageEnabled } from "@/lib/usage-model";
import { runTool } from "@/lib/api/tools";

/** Gebruik meten (R4). */

describe("gebruik (model)", () => {
  it("laatste 8 weken vanaf maandag, oudste eerst", () => {
    const w = lastWeeks("2026-12-06"); // zondag
    expect(w).toHaveLength(8);
    expect(w.at(-1)).toBe("2026-11-30");
    expect(w[0]).toBe("2026-10-12");
  });

  it("vult ontbrekende weken met 0", () => {
    const rows = fillWeeks(["2026-11-23", "2026-11-30"], { active: [{ week: "2026-11-30", n: 3 }], activeApp: [], activeApi: [], boardsUpdated: [], itemChanges: [], feedbackNew: [] });
    expect(rows.map((r) => r.active)).toEqual([0, 3]);
  });
});

describe("gebruik (database)", () => {
  const stamp = Date.now();
  let admin: CurrentUser, ann: CurrentUser;
  const cu = async (name: string, isAdmin = false): Promise<CurrentUser> => {
    const u = await upsertUserFromLogin({ entraOid: null, email: `use-${name}-${stamp}@test.local`, name, isAdmin });
    return { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
  };

  beforeAll(async () => {
    [admin, ann] = await Promise.all([cu("Admin", true), cu("Ann")]);
    forgetRecorded();
  });
  afterAll(() => vi.unstubAllEnvs());

  it("staat standaard uit: niets bijhouden, geen overzicht, geen tool", async () => {
    vi.stubEnv("GEBRUIK_METEN", "");
    expect(usageEnabled()).toBe(false);
    await recordActive(ann.id, "app");
    expect(await db.select().from(userActivityDays).where(eq(userActivityDays.userId, ann.id))).toEqual([]);
    await expect(usageStatistics(admin)).rejects.toThrow(/staat uit/);
    await expect(runTool(admin, "admin_usage", {})).rejects.toThrow(/Onbekende tool/);
    vi.stubEnv("GEBRUIK_METEN", "aan");
    forgetRecorded();
  });

  it("één regel per collega per dag en kanaal", async () => {
    await recordActive(ann.id, "app");
    await recordActive(ann.id, "app");
    forgetRecorded();
    await recordActive(ann.id, "app"); // ander proces: botst niet
    await recordActive(ann.id, "api");
    const rows = await db.select().from(userActivityDays).where(eq(userActivityDays.userId, ann.id));
    expect(rows.map((r) => r.via).sort()).toEqual(["api", "app"]);
    expect(rows.every((r) => r.day === dayInNl())).toBe(true);
  });

  it("alleen beheerders zien het overzicht", async () => {
    await expect(usageStatistics(ann)).rejects.toThrow(/beheerders/);
    await expect(runTool(ann, "admin_usage", {})).rejects.toThrow();
  });

  it("telt actieve collega's, bijgewerkte borden en open feedback per week", async () => {
    const before = await usageStatistics(admin);
    const space = (await createSharedSpace(admin, `Gebruik ${stamp}`)).id;
    const board = (await createDatabase(admin, { spaceId: space }, { title: "Acties", template: "bord" })).id;
    await createRow(admin, board, { title: "Flyer" });
    await createRow(admin, board, { title: "Mail" });
    await recordActive(admin.id, "app");
    await db.insert(feedback).values({ userId: ann.id, kind: "bug", title: "Knop doet niets", via: "app", status: "sent" });

    const after = await usageStatistics(admin);
    const now = after.weeks.at(-1)!;
    const was = before.weeks.at(-1)!;
    expect(now.week).toBe(lastWeeks(dayInNl()).at(-1));
    expect(now.active).toBe(was.active + 1); // de beheerder; Ann telde al mee
    expect(now.activeApi).toBeGreaterThanOrEqual(1);
    expect(now.boardsUpdated).toBe(was.boardsUpdated + 1);
    expect(now.itemChanges).toBeGreaterThanOrEqual(was.itemChanges + 2);
    expect(now.feedbackNew).toBe(was.feedbackNew + 1);
    expect(after.feedback.open).toBe(before.feedback.open + 1);
    expect(after.boards).toBe(before.boards + 1);
    expect(after).not.toHaveProperty("lastActive"); // nooit iets per persoon

    const viaApi = (await runTool(admin, "admin_usage", {})) as { weeks: unknown[] };
    expect(viaApi.weeks).toHaveLength(8);
  });
});
