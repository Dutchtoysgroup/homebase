import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { feedback } from "@/db/schema";
import { upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { FeedbackError, sendFeedback } from "@/lib/feedback";
import { cleanRoute, cleanText, cleanTitle, describeUserAgent, FEEDBACK_LIMITS, issueBody, plainBlock } from "@/lib/feedback-format";
import { forgetLabels } from "@/lib/github";
import { runTool, ToolError, toolsFor } from "@/lib/api/tools";

const stamp = Date.now();
let n = 0;
async function newUser(): Promise<CurrentUser> {
  const u = await upsertUserFromLogin({ entraOid: null, email: `feedback-${stamp}-${++n}@test.local`, name: `Melder Geheim ${n}` });
  return { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
}

type Call = { url: string; method: string; body: Record<string, unknown> | null };

/** Nep-GitHub: labels bestaan nog niet, issues krijgen oplopende nummers. */
function fakeGitHub(opts: { issueStatus?: number; rejectLabels?: boolean } = {}) {
  const calls: Call[] = [];
  let next = 41;
  const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    calls.push({ url, method, body });
    expect((init?.headers as Record<string, string>).Authorization).toBe("Bearer test-token");
    if (url.includes("/labels/") && method === "GET") return new Response("{}", { status: 404 });
    if (url.endsWith("/labels") && method === "POST") return new Response("{}", { status: 201 });
    if (url.endsWith("/issues") && method === "POST") {
      if (opts.rejectLabels && body?.labels) return Response.json({ message: "Validation Failed" }, { status: 422 });
      if (opts.issueStatus && opts.issueStatus >= 300) return Response.json({ message: "Bad credentials" }, { status: opts.issueStatus });
      next++;
      return Response.json({ number: next, html_url: `https://github.com/Dutchtoysgroup/homebase/issues/${next}` }, { status: 201 });
    }
    return new Response("{}", { status: 500 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return calls;
}

beforeEach(() => {
  forgetLabels();
  vi.stubEnv("GITHUB_FEEDBACK_TOKEN", "test-token");
  vi.stubEnv("GITHUB_FEEDBACK_REPO", "Dutchtoysgroup/homebase");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("opmaak van het issue", () => {
  it("zet de omschrijving als platte tekst in een codeblok dat er niet uit kan breken", () => {
    const evil = "Kijk @iemand <script>alert(1)</script> [link](https://x) \n```\n# kop\n````";
    const block = plainBlock(evil);
    expect(block.startsWith("`````text\n")).toBe(true);
    expect(block.endsWith("\n`````")).toBe(true);
    const body = issueBody(evil, { kind: "bug", reporter: "Liv de Vries", reference: "hb-12345678", route: "/p/abc", serverVersion: "1.3.0", via: "web", browser: "Chrome 142 op macOS" });
    expect(body).toContain("- Gemeld door: `Liv de Vries`");
    expect(body).toContain("- Soort: Bug");
    expect(body).toContain("- Pagina: `/p/abc`");
    expect(body).toContain("- Homebase-versie: `1.3.0`");
    expect(body).toContain("- Gebruikt in: `Web-app (browser)`");
    expect(body).toContain("- Melding: `hb-12345678`");
  });

  it("haalt backticks en regeleinden uit contextwaarden", () => {
    const body = issueBody("", { kind: "other", reporter: "Naam`met\nregel", reference: "hb-1", route: null, serverVersion: "1`\n# x", via: "desktop", desktopVersion: "1.3.0", platform: "macOS", browser: null });
    expect(body).toContain("- Homebase-versie: `1# x`");
    expect(body).toContain("- Gebruikt in: `Desktop-app 1.3.0 (macOS)`");
    expect(body).toContain("- Gemeld door: `Naammetregel`");
    expect(body).toContain("_Geen omschrijving._");
  });

  it("kapt af en ruimt stuurtekens op", () => {
    expect(cleanTitle("  Een\n titel\u0000 met\tregels  ")).toBe("Een titel met regels");
    expect(cleanTitle("x".repeat(500)).length).toBe(FEEDBACK_LIMITS.title);
    expect(cleanText("a\r\nb‮c")).toBe("a\nbc");
    expect(cleanText("y".repeat(9000))).toMatch(/… \(afgekapt\)$/);
  });

  it("neemt alleen het pad van de pagina mee, zonder zoekopdracht", () => {
    expect(cleanRoute("/zoeken?q=geheim#x")).toBe("/zoeken");
    expect(cleanRoute("https://homebase.dashboard-exit.com/p/1234")).toBe("/p/1234");
    expect(cleanRoute("/p/<script>")).toBe("/p/%3Cscript%3E");
    expect(cleanRoute(undefined)).toBeNull();
  });

  it("herkent browser en systeem", () => {
    expect(describeUserAgent("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36")).toBe("Chrome 142 op macOS");
    expect(describeUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0")).toBe("Firefox 140 op Windows");
    expect(describeUserAgent("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.1 Safari/605.1.15")).toBe("Safari 19 op macOS");
    expect(describeUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Electron/38.1.0 Safari/537.36 HomebaseDesktop/1.3.0")).toBe("Electron 38 (Chrome 140) op Windows");
    expect(describeUserAgent(null)).toBeNull();
  });
});

describe("feedback versturen", () => {
  it("maakt een issue met label en context, met de naam maar zonder e-mail van de melder", async () => {
    const user = await newUser();
    const calls = fakeGitHub();
    const r = await sendFeedback(
      user,
      { kind: "bug", title: "Opslaan lukt niet", description: `Mijn naam is niet relevant, @everyone`, page: "/p/abc?x=1" },
      { via: "web", userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/142.0.0.0 Safari/537.36" },
    );
    expect(r.number).toBe(42);
    expect(r.url).toContain("/issues/42");

    const labelCreate = calls.find((c) => c.url.endsWith("/labels") && c.method === "POST");
    expect(labelCreate?.body).toMatchObject({ name: "bug" });
    const issue = calls.find((c) => c.url.endsWith("/issues"))!;
    expect(issue.url).toBe("https://api.github.com/repos/Dutchtoysgroup/homebase/issues");
    expect(issue.body).toMatchObject({ title: "Opslaan lukt niet", labels: ["bug"] });
    const body = String(issue.body!.body);
    expect(body).toContain(`- Gemeld door: \`${user.name}\``);
    expect(body).not.toContain(user.email);
    expect(body).toContain("```text\nMijn naam is niet relevant, @everyone\n```");
    expect(body).toContain("- Pagina: `/p/abc`");
    expect(body).toContain("Chrome 142 op macOS");
    expect(body).toContain(`hb-${r.id.slice(0, 8)}`);

    const [row] = await db.select().from(feedback).where(eq(feedback.id, r.id));
    expect(row).toMatchObject({ userId: user.id, kind: "bug", status: "sent", issueNumber: 42, via: "web" });
  });

  it("vraagt een label maar één keer na", async () => {
    const user = await newUser();
    const calls = fakeGitHub();
    await sendFeedback(user, { kind: "feature", title: "Herhalende taken" }, { via: "web" });
    await sendFeedback(user, { kind: "feature", title: "Nog een wens" }, { via: "web" });
    expect(calls.filter((c) => c.url.includes("/labels")).length).toBe(2); // één GET en één POST
    expect(calls.filter((c) => c.url.endsWith("/issues")).every((c) => (c.body!.labels as string[])[0] === "enhancement")).toBe(true);
  });

  it("stuurt het issue zonder label als GitHub het label weigert", async () => {
    const user = await newUser();
    const calls = fakeGitHub({ rejectLabels: true });
    const r = await sendFeedback(user, { kind: "other", title: "Compliment" }, { via: "api" });
    expect(r.number).toBe(42);
    const posts = calls.filter((c) => c.url.endsWith("/issues"));
    expect(posts).toHaveLength(2);
    expect(posts[1].body!.labels).toBeUndefined();
  });

  it("geeft een nette melding zonder sleutel en slaat niets op", async () => {
    vi.stubEnv("GITHUB_FEEDBACK_TOKEN", "");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const user = await newUser();
    await expect(sendFeedback(user, { kind: "bug", title: "Iets stuk" }, { via: "web" })).rejects.toMatchObject({ status: 503, message: expect.stringMatching(/staat nog niet aan/) });
    await expect(runTool(user, "send_feedback", { kind: "bug", title: "Iets stuk" })).rejects.toMatchObject({ status: 503 });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await db.select().from(feedback).where(eq(feedback.userId, user.id))).toHaveLength(0);
  });

  it("weigert te korte of te lange invoer", async () => {
    fakeGitHub();
    const user = await newUser();
    await expect(sendFeedback(user, { kind: "bug", title: "  x " }, { via: "web" })).rejects.toBeInstanceOf(FeedbackError);
    await expect(sendFeedback(user, { kind: "bug", title: "Lang", description: "z".repeat(FEEDBACK_LIMITS.description + 1) }, { via: "web" })).rejects.toThrow(/hooguit 5000/);
    await expect(sendFeedback(user, { kind: "spam" as "bug", title: "Soort klopt niet" }, { via: "web" })).rejects.toThrow(/Kies een soort/);
  });

  it("houdt zich aan de limiet per uur; mislukte pogingen tellen niet mee", async () => {
    const user = await newUser();
    fakeGitHub({ issueStatus: 500 });
    await expect(sendFeedback(user, { kind: "bug", title: "Mislukt" }, { via: "web" })).rejects.toMatchObject({ status: 502 });
    fakeGitHub();
    for (let i = 0; i < FEEDBACK_LIMITS.perHour; i++) await sendFeedback(user, { kind: "bug", title: `Melding ${i}` }, { via: "web" });
    await expect(sendFeedback(user, { kind: "bug", title: "Eén te veel" }, { via: "web" })).rejects.toMatchObject({ status: 429, message: expect.stringMatching(/afgelopen uur/) });
    const rows = await db.select().from(feedback).where(eq(feedback.userId, user.id));
    expect(rows.filter((r) => r.status === "sent")).toHaveLength(FEEDBACK_LIMITS.perHour);
    expect(rows.filter((r) => r.status === "failed")).toHaveLength(1);
    // Een collega heeft er geen last van.
    expect((await sendFeedback(await newUser(), { kind: "bug", title: "Van een ander" }, { via: "web" })).number).toBeGreaterThan(0);
  });

  it("zegt het als de sleutel niet (meer) werkt", async () => {
    const user = await newUser();
    fakeGitHub({ issueStatus: 401 });
    await expect(sendFeedback(user, { kind: "bug", title: "Sleutel verlopen" }, { via: "web" })).rejects.toThrow(/sleutel is ongeldig of verlopen/);
    const [row] = await db.select().from(feedback).where(eq(feedback.userId, user.id));
    expect(row.status).toBe("failed");
    expect(row.error).toContain("401");
    expect(row.error).not.toContain("test-token");
  });

  it("werkt ook als tool, met dezelfde controles", async () => {
    const user = await newUser();
    expect(toolsFor(user).map((t) => t.name)).toContain("send_feedback");
    const calls = fakeGitHub();
    const r = (await runTool(user, "send_feedback", { kind: "feature", title: "Via de MCP", page: "/taken" })) as { number: number };
    expect(r.number).toBe(42);
    expect(String(calls.find((c) => c.url.endsWith("/issues"))!.body!.body)).toContain("- Gebruikt in: `API of MCP`");
    await expect(runTool(user, "send_feedback", { kind: "feature", title: "x" })).rejects.toBeInstanceOf(ToolError);
  });

  it("laat een uitgezet account geen feedback sturen", async () => {
    fakeGitHub();
    const user = { ...(await newUser()), active: false };
    await expect(runTool(user, "send_feedback", { kind: "bug", title: "Ik ben uit" })).rejects.toMatchObject({ status: 403 });
  });
});
