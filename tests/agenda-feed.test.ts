import { beforeAll, describe, expect, it } from "vitest";
import { upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { myTasks, quickAddTodo } from "@/lib/databases";
import { buildIcs, calendarFeedIcs, getCalendarFeed, removeCalendarFeed, resetCalendarFeed, userForFeedToken } from "@/lib/agenda-feed";
import { runTool } from "@/lib/api/tools";
import { GET } from "@/app/agenda/[token]/route";

/** R42: persoonlijke agendafeed (ICS) voor Outlook. */

process.env.AUTH_SECRET ??= "test-geheim-voor-de-agenda-0123456789";
const stamp = Date.now();
let ricardo: CurrentUser;

const tokenOf = (url: string) => url.split("/agenda/")[1]!.replace(/\.ics$/, "");

beforeAll(async () => {
  const u = await upsertUserFromLogin({ entraOid: null, email: `ag-${stamp}@test.local`, name: "Ricardo Agenda" });
  ricardo = { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
});

describe("agendafeed", () => {
  it("maakt een link die alleen met het juiste geheim werkt", async () => {
    expect(await getCalendarFeed(ricardo)).toBeNull();
    const { url } = await resetCalendarFeed(ricardo);
    expect(url).toMatch(/\/agenda\/[0-9a-f-]{36}\.[A-Za-z0-9_-]{32}\.ics$/);
    expect((await getCalendarFeed(ricardo))?.url).toBe(url);
    const token = tokenOf(url);
    expect((await userForFeedToken(token))?.id).toBe(ricardo.id);
    // Geknoeid geheim of verzonnen id: niets.
    expect(await userForFeedToken(token.slice(0, -1) + (token.endsWith("A") ? "B" : "A"))).toBeNull();
    expect(await userForFeedToken("00000000-0000-0000-0000-000000000000." + token.split(".")[1])).toBeNull();
    expect(await userForFeedToken("onzin")).toBeNull();
  });

  it("een nieuwe link maakt de oude ongeldig; uitzetten maakt hem weg", async () => {
    const oud = tokenOf((await resetCalendarFeed(ricardo)).url);
    const nieuw = tokenOf((await resetCalendarFeed(ricardo)).url);
    expect(nieuw).not.toBe(oud);
    expect(await userForFeedToken(oud)).toBeNull();
    expect((await userForFeedToken(nieuw))?.id).toBe(ricardo.id);
    await removeCalendarFeed(ricardo);
    expect(await userForFeedToken(nieuw)).toBeNull();
    expect(await getCalendarFeed(ricardo)).toBeNull();
  });

  it("de feed bevat taken met een datum, met titel", async () => {
    await quickAddTodo(ricardo, `Offerte, nakijken; ${stamp}`, "2026-12-10");
    await quickAddTodo(ricardo, `Zonder datum ${stamp}`, null);
    const ics = await calendarFeedIcs(ricardo);
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics).toContain(`SUMMARY:Offerte\\, nakijken\\; ${stamp}`);
    expect(ics).toContain("DTSTART;VALUE=DATE:20261210");
    expect(ics).toContain("DTEND;VALUE=DATE:20261211");
    expect(ics).not.toContain(`Zonder datum ${stamp}`);
    expect(ics.trimEnd().endsWith("END:VCALENDAR")).toBe(true);
  });

  it("taken met een tijd worden een afspraak in UTC; lange regels worden gevouwen", async () => {
    const [base] = await myTasks(ricardo);
    const ics = buildIcs([{ ...base!, day: "2026-07-01", time: "09:30", title: "x".repeat(120) }], new Date("2026-06-01T00:00:00Z"));
    expect(ics).toContain("DTSTART:20260701T073000Z"); // zomertijd: 09:30 in Nederland = 07:30 UTC
    expect(ics).toContain("DTEND:20260701T080000Z");
    for (const line of ics.split("\r\n")) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
  });

  it("de route geeft ICS met een goede link en 404 met een foute", async () => {
    const { url } = await resetCalendarFeed(ricardo);
    const token = url.split("/agenda/")[1]!;
    const ok = await GET(new Request(url), { params: Promise.resolve({ token }) });
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toContain("text/calendar");
    expect(await ok.text()).toContain("BEGIN:VCALENDAR");
    const fout = await GET(new Request(url), { params: Promise.resolve({ token: "x.ics" }) });
    expect(fout.status).toBe(404);
  });

  it("API-tools tonen en vervangen de link", async () => {
    const before = (await runTool(ricardo, "get_calendar_feed", {})) as { url: string };
    const reset = (await runTool(ricardo, "reset_calendar_feed", {})) as { url: string };
    expect(reset.url).not.toBe(before.url);
    expect(((await runTool(ricardo, "get_calendar_feed", {})) as { url: string }).url).toBe(reset.url);
    expect(await runTool(ricardo, "reset_calendar_feed", { remove: true })).toEqual({ url: null });
  });
});
