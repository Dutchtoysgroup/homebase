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
    expect(await getSettings(liv)).toEqual({ narrowPages: false, updateReminder: "elke", deadlineReminders: true, reminderEmail: false, deadlineMail: "team", digest: "uit", showAssigned: true });
    expect(await setSettings(liv, { narrowPages: true })).toEqual({ narrowPages: true, updateReminder: "elke", deadlineReminders: true, reminderEmail: false, deadlineMail: "team", digest: "uit", showAssigned: true });
    expect(await getSettings(liv)).toEqual({ narrowPages: true, updateReminder: "elke", deadlineReminders: true, reminderEmail: false, deadlineMail: "team", digest: "uit", showAssigned: true });
  });

  it("onthoudt hoe vaak de app om een update vraagt", async () => {
    expect(await setSettings(liv, { updateReminder: "tien" })).toEqual({ narrowPages: true, updateReminder: "tien", deadlineReminders: true, reminderEmail: false, deadlineMail: "team", digest: "uit", showAssigned: true });
    expect(await setSettings(liv, { updateReminder: "dagelijks" })).toMatchObject({ updateReminder: "dagelijks" });
  });

  it("mail staat standaard uit en is per soort aan te zetten", async () => {
    expect(await setSettings(liv, { reminderEmail: true, digest: "wekelijks", deadlineReminders: false })).toMatchObject({ reminderEmail: true, digest: "wekelijks", deadlineReminders: false });
    expect(await setSettings(liv, { digest: "onzin" as never })).toMatchObject({ digest: "uit", showAssigned: true });
    await setSettings(liv, { reminderEmail: false, deadlineReminders: true });
  });

  it("werkt ook via de API", async () => {
    await runTool(liv, "update_settings", { narrowPages: false, updateReminder: "elke" });
    expect(await runTool(liv, "get_settings", {})).toEqual({ narrowPages: false, updateReminder: "elke", deadlineReminders: true, reminderEmail: false, deadlineMail: "team", digest: "uit", showAssigned: true, notificationMail: { mention: true, comment: true, assigned: true, share: true, space: true, automation: true, change: false }, notificationPush: { mention: true, comment: true, assigned: true, share: true, space: true, automation: true, change: true, reminder: true } });
    await expect(runTool(liv, "update_settings", { updateReminder: "wekelijks" })).rejects.toThrow();
  });
});
