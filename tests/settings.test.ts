import { beforeAll, describe, expect, it } from "vitest";
import { alsBestaandAccount } from "./bestaand-account";
import { upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { getSettings, setSettings } from "@/lib/settings";
import { runTool } from "@/lib/api/tools";
import { appearanceAttributes, parseAppearance } from "@/lib/theme";

const stamp = Date.now();
let liv: CurrentUser;

beforeAll(async () => {
  const u = await upsertUserFromLogin({ entraOid: `set-${stamp}`, email: `set-${stamp}@test.local`, name: "Liv" });
  liv = { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
  await alsBestaandAccount(u.id);
});

describe("persoonlijke instellingen", () => {
  it("zet pagina's standaard over de hele breedte en onthoudt smallere pagina's", async () => {
    expect(await getSettings(liv)).toEqual({ narrowPages: false, updateReminder: "elke", deadlineReminders: true, reminderEmail: false, deadlineMail: "team", digest: "uit", showAssigned: true, theme: "systeem", colorScheme: "groen" });
    expect(await setSettings(liv, { narrowPages: true })).toEqual({ narrowPages: true, updateReminder: "elke", deadlineReminders: true, reminderEmail: false, deadlineMail: "team", digest: "uit", showAssigned: true, theme: "systeem", colorScheme: "groen" });
    expect(await getSettings(liv)).toEqual({ narrowPages: true, updateReminder: "elke", deadlineReminders: true, reminderEmail: false, deadlineMail: "team", digest: "uit", showAssigned: true, theme: "systeem", colorScheme: "groen" });
  });

  it("onthoudt hoe vaak de app om een update vraagt", async () => {
    expect(await setSettings(liv, { updateReminder: "tien" })).toEqual({ narrowPages: true, updateReminder: "tien", deadlineReminders: true, reminderEmail: false, deadlineMail: "team", digest: "uit", showAssigned: true, theme: "systeem", colorScheme: "groen" });
    expect(await setSettings(liv, { updateReminder: "dagelijks" })).toMatchObject({ updateReminder: "dagelijks" });
  });

  it("mail staat standaard uit en is per soort aan te zetten", async () => {
    expect(await setSettings(liv, { reminderEmail: true, digest: "wekelijks", deadlineReminders: false })).toMatchObject({ reminderEmail: true, digest: "wekelijks", deadlineReminders: false });
    expect(await setSettings(liv, { digest: "onzin" as never })).toMatchObject({ digest: "uit", showAssigned: true, theme: "systeem", colorScheme: "groen" });
    await setSettings(liv, { reminderEmail: false, deadlineReminders: true });
  });

  it("onthoudt licht of donker en het kleurschema; standaard zoals het apparaat en groen (#49)", async () => {
    expect(await setSettings(liv, { theme: "donker" })).toMatchObject({ theme: "donker", colorScheme: "groen" });
    expect(await setSettings(liv, { colorScheme: "blauw" })).toMatchObject({ theme: "donker", colorScheme: "blauw" });
    expect(await setSettings(liv, { theme: "onzin" as never, colorScheme: "onzin" as never })).toMatchObject({ theme: "systeem", colorScheme: "groen" });
    await expect(runTool(liv, "update_settings", { colorScheme: "fluor" })).rejects.toThrow();
    expect(parseAppearance("donker.blauw")).toEqual({ theme: "donker", colorScheme: "blauw" });
    expect(parseAppearance(undefined)).toEqual({ theme: "systeem", colorScheme: "groen" });
    expect(appearanceAttributes(parseAppearance("raar.."))).toEqual({});
    expect(appearanceAttributes({ theme: "licht", colorScheme: "paars" })).toEqual({ "data-thema": "licht", "data-kleur": "paars" });
  });

  it("werkt ook via de API", async () => {
    await runTool(liv, "update_settings", { narrowPages: false, updateReminder: "elke" });
    expect(await runTool(liv, "get_settings", {})).toEqual({ narrowPages: false, updateReminder: "elke", deadlineReminders: true, reminderEmail: false, deadlineMail: "team", digest: "uit", showAssigned: true, theme: "systeem", colorScheme: "groen", notificationMail: { mention: false, comment: false, assigned: false, share: false, space: false, automation: false, change: false }, notificationPush: { mention: true, comment: true, assigned: true, share: true, space: true, automation: true, change: true, reminder: true }, labs: [] });
    await expect(runTool(liv, "update_settings", { updateReminder: "wekelijks" })).rejects.toThrow();
  });
});
