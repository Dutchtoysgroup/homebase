import { beforeAll, describe, expect, it } from "vitest";
import { upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { getSettings, setSettings } from "@/lib/settings";
import { runTool } from "@/lib/api/tools";

const stamp = Date.now();
let liv: CurrentUser;

beforeAll(async () => {
  const u = await upsertUserFromLogin({ entraOid: `set-${stamp}`, email: `set-${stamp}@test.local`, name: "Liv" });
  liv = { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
});

describe("persoonlijke instellingen", () => {
  it("zet pagina's standaard over de hele breedte en onthoudt smallere pagina's", async () => {
    expect(await getSettings(liv)).toEqual({ narrowPages: false });
    expect(await setSettings(liv, { narrowPages: true })).toEqual({ narrowPages: true });
    expect(await getSettings(liv)).toEqual({ narrowPages: true });
  });

  it("werkt ook via de API", async () => {
    await runTool(liv, "update_settings", { narrowPages: false });
    expect(await runTool(liv, "get_settings", {})).toEqual({ narrowPages: false });
  });
});
