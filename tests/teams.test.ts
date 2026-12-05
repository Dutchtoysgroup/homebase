import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { getSidebar, sharePage, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { createDatabase, createRow } from "@/lib/databases";
import { listAutomations, runButton, saveAutomation, automationLog } from "@/lib/automations";
import { actionSchema, describeAutomation } from "@/lib/automation-model";
import { isTeamsWorkflowUrl, maskTeamsUrl, teamsPayload } from "@/lib/teams";

/** Plan 4.12: berichten in een Teams-kanaal via een automatisering. */
const URL_OK = "https://prod-12.westeurope.logic.azure.com:443/workflows/abc/triggers/manual/paths/invoke?api-version=2016-06-01&sig=geheim";
const stamp = Date.now();
let sven: CurrentUser, liv: CurrentUser;
const cu = (u: CurrentUser) => ({ id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email });

beforeAll(async () => {
  sven = cu(await upsertUserFromLogin({ entraOid: null, email: `teams-sven-${stamp}@test.local`, name: "Sven Teams" }));
  liv = cu(await upsertUserFromLogin({ entraOid: null, email: `teams-liv-${stamp}@test.local`, name: "Liv Teams" }));
});
afterEach(() => vi.unstubAllGlobals());

describe("Teams-link", () => {
  it("accepteert alleen links van Microsoft-workflows over https", () => {
    expect(isTeamsWorkflowUrl(URL_OK)).toBe(true);
    expect(isTeamsWorkflowUrl("https://default123.environment.api.powerplatform.com/powerautomate/automations/direct/workflows/x")).toBe(true);
    expect(isTeamsWorkflowUrl("https://exittoys.webhook.office.com/webhookb2/x")).toBe(true);
    expect(isTeamsWorkflowUrl("http://prod-12.westeurope.logic.azure.com/x")).toBe(false);
    expect(isTeamsWorkflowUrl("https://logic.azure.com.evil.example/x")).toBe(false);
    expect(isTeamsWorkflowUrl("https://evil.example/?u=.logic.azure.com")).toBe(false);
    expect(isTeamsWorkflowUrl("https://user:pw@prod.logic.azure.com/x")).toBe(false);
    expect(isTeamsWorkflowUrl("https://prod.logic.azure.com:8443/x")).toBe(false);
    expect(isTeamsWorkflowUrl("https://.logic.azure.com/x")).toBe(false);
    expect(isTeamsWorkflowUrl("geen link")).toBe(false);
    expect(maskTeamsUrl(URL_OK)).toBe("prod-12.westeurope.logic.azure.com/…");
    expect(actionSchema.safeParse({ type: "teams", url: "https://example.com/x", message: "hoi" }).success).toBe(false);
  });

  it("maakt een kaart met de tekst en een knop naar Homebase", () => {
    const p = teamsPayload({ message: "Staat klaar", boardTitle: "Campagnes", itemTitle: "Kerstmailing", link: "https://homebase.test/p/1", automation: "Klaar melden" });
    const card = p.attachments[0].content;
    expect(card.body.map((b) => b.text)).toEqual(["Kerstmailing · Campagnes", "Staat klaar", "Automatisering: Klaar melden"]);
    expect(card.actions[0]).toEqual({ type: "Action.OpenUrl", title: "Openen in Homebase", url: "https://homebase.test/p/1" });
  });
});

describe("Teams-actie in een automatisering", () => {
  it("post het bericht naar de workflow, en toont de link alleen aan wie mag wijzigen", async () => {
    const space = (await getSidebar(sven)).privateSpace!;
    const board = (await createDatabase(sven, { spaceId: space.space.id }, { title: `Teams ${stamp}`, template: "bord" })).id;
    const { id } = await saveAutomation(sven, board, {
      name: "Naar Teams",
      trigger: { type: "button", label: "Meld" },
      actions: [{ type: "teams", url: URL_OK, channel: "Marketing", message: "{item} staat klaar" }],
    });
    expect(describeAutomation((await listAutomations(sven, board)).automations[0], (await import("@/lib/db-templates")).makeDbSchema("bord"))).toContain("stuur een bericht naar Teams (Marketing)");

    const calls: { url: string; body: unknown; redirect?: string }[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      calls.push({ url, body: JSON.parse(String(init.body)), redirect: init.redirect });
      return new Response("", { status: 202 });
    });
    const row = await createRow(sven, board, { title: "Kerstmailing" });
    await runButton(sven, id, row.id);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(URL_OK);
    expect(calls[0].redirect).toBe("manual");
    expect(JSON.stringify(calls[0].body)).toContain("Kerstmailing staat klaar");
    expect((await automationLog(sven, id))[0].status).toBe("ok");

    // Teams weigert: de fout komt in het logboek.
    vi.stubGlobal("fetch", async () => new Response("", { status: 404 }));
    await runButton(sven, id, row.id).catch(() => {});
    const log = await automationLog(sven, id);
    expect(log[0].status).toBe("error");

    // Wie alleen meekijkt, ziet de geheime link niet.
    await sharePage(sven, board, liv.id, "read");
    const seen = (await listAutomations(liv, board)).automations[0].actions[0] as { url: string };
    expect(seen.url).toBe("prod-12.westeurope.logic.azure.com/…");
    const own = (await listAutomations(sven, board)).automations[0].actions[0] as { url: string };
    expect(own.url).toBe(URL_OK);
  });
});
