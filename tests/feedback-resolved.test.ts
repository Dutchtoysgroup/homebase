import { afterEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { feedback, users } from "@/db/schema";
import { upsertUserFromLogin } from "@/lib/access";
import { notifyResolvedFeedback } from "@/lib/feedback-resolved";
import { resolvedMail } from "@/lib/feedback-format";
import { forgetMailToken, mailConfig, type MailConfig } from "@/lib/mail";
import type { GitHubConfig } from "@/lib/github";

const gh: GitHubConfig = { token: "test-token", repo: "Dutchtoysgroup/homebase", api: "https://gh.test" };
const graph: MailConfig = { via: "graph", from: "automation@dutchtoysgroup.com", fromName: "Homebase", tenantId: "t", clientId: "c", clientSecret: "s" };
const stamp = Date.now();
let n = 0;
let issueNo = 9000 + Math.floor(Math.random() * 1000) * 10;

async function newFeedback(opts: { active?: boolean } = {}) {
  const u = await upsertUserFromLogin({ entraOid: null, email: `opgelost-${stamp}-${++n}@test.local`, name: `Liv Melder ${n}` });
  if (opts.active === false) await db.update(users).set({ active: false }).where(eq(users.id, u.id));
  const number = ++issueNo;
  const [row] = await db
    .insert(feedback)
    .values({ userId: u.id, kind: "bug", title: `Knop doet niets ${n}`, via: "web", status: "sent", issueNumber: number, issueUrl: `https://github.com/Dutchtoysgroup/homebase/issues/${number}` })
    .returning();
  return { row, user: u, number };
}

type Closed = { number: number; state_reason: string; closed_at: string };

/** Nep-GitHub en nep-Graph. Houdt bij welke mails er zijn verstuurd. */
function fakeServices(closed: Closed[], opts: { mailStatus?: number; commit?: boolean } = {}) {
  const mails: { to: string; subject: string; html: string }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith("https://gh.test/repos/Dutchtoysgroup/homebase/issues?")) return Response.json(closed);
      const ev = url.match(/\/issues\/(\d+)\/events/);
      if (ev)
        return Response.json(
          opts.commit === false
            ? [{ event: "closed", commit_id: null, actor: { login: "svendijk2408" } }]
            : [{ event: "referenced", commit_id: "aaa" }, { event: "closed", commit_id: "abc1234def5678", actor: { login: "svendijk2408" } }],
        );
      if (url.endsWith("/commits/abc1234def5678"))
        return Response.json({ sha: "abc1234def5678", html_url: "https://github.com/Dutchtoysgroup/homebase/commit/abc1234def5678", commit: { author: { name: "Sven Dijk" }, message: "Knop werkt weer\n\nFixes #1" } });
      if (url.includes("login.microsoftonline.com")) return Response.json({ access_token: "graph-token", expires_in: 3600 });
      if (url.includes("graph.microsoft.com")) {
        const body = JSON.parse(String(init?.body));
        mails.push({ to: body.message.toRecipients[0].emailAddress.address, subject: body.message.subject, html: body.message.body.content });
        return new Response(null, { status: opts.mailStatus ?? 202 });
      }
      return new Response("{}", { status: 500 });
    }),
  );
  return mails;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  forgetMailToken();
});

const recent = () => new Date(Date.now() - 3600_000).toISOString();

describe("mail als feedback is opgelost", () => {
  it("mailt de melder één keer, met wie het oploste en de commit", async () => {
    const { row, user, number } = await newFeedback();
    const mails = fakeServices([{ number, state_reason: "completed", closed_at: recent() }]);
    await notifyResolvedFeedback({ github: gh, mail: graph });
    const mine = mails.filter((m) => m.to === user.email);
    expect(mine).toHaveLength(1);
    expect(mine[0].subject).toBe(`Opgelost: ${row.title}`);
    expect(mine[0].html).toContain("Sven Dijk");
    expect(mine[0].html).toContain("https://github.com/Dutchtoysgroup/homebase/commit/abc1234def5678");
    expect(mine[0].html).toContain("abc1234");
    const [after] = await db.select().from(feedback).where(eq(feedback.id, row.id));
    expect(after.resolvedMail).toBe("sent");
    expect(after.resolvedAt).not.toBeNull();

    // Tweede ronde: niets meer.
    await notifyResolvedFeedback({ github: gh, mail: graph });
    expect(mails.filter((m) => m.to === user.email)).toHaveLength(1);
  });

  it("noemt wie het sloot als er geen commit is", async () => {
    const { user, number } = await newFeedback();
    const mails = fakeServices([{ number, state_reason: "completed", closed_at: recent() }], { commit: false });
    await notifyResolvedFeedback({ github: gh, mail: graph });
    const mine = mails.find((m) => m.to === user.email)!;
    expect(mine.html).toContain("svendijk2408");
    expect(mine.html).not.toContain("/commit/");
  });

  it("geen mail bij not planned, een oud issue of een uitgezette melder", async () => {
    const a = await newFeedback();
    const b = await newFeedback();
    const c = await newFeedback({ active: false });
    const mails = fakeServices([
      { number: a.number, state_reason: "not_planned", closed_at: recent() },
      { number: b.number, state_reason: "completed", closed_at: new Date(Date.now() - 30 * 86_400_000).toISOString() },
      { number: c.number, state_reason: "completed", closed_at: recent() },
    ]);
    await notifyResolvedFeedback({ github: gh, mail: graph });
    expect(mails.filter((m) => [a.user.email, b.user.email, c.user.email].includes(m.to))).toHaveLength(0);
    for (const x of [a, b, c]) {
      const [r] = await db.select().from(feedback).where(eq(feedback.id, x.row.id));
      expect(r.resolvedMail).toBe("skipped");
    }
  });

  it("probeert een mislukte mail opnieuw", async () => {
    const { row, user, number } = await newFeedback();
    fakeServices([{ number, state_reason: "completed", closed_at: recent() }], { mailStatus: 403 });
    await notifyResolvedFeedback({ github: gh, mail: graph });
    let [r] = await db.select().from(feedback).where(eq(feedback.id, row.id));
    expect(r.resolvedMail).toBe("failed");
    expect(r.resolvedMailError).toContain("403");

    const mails = fakeServices([{ number, state_reason: "completed", closed_at: recent() }]);
    await notifyResolvedFeedback({ github: gh, mail: graph });
    expect(mails.filter((m) => m.to === user.email)).toHaveLength(1);
    [r] = await db.select().from(feedback).where(eq(feedback.id, row.id));
    expect(r.resolvedMail).toBe("sent");
    expect(r.resolvedMailAttempts).toBe(2);
  });

  it("doet niets zonder mailinstellingen", async () => {
    const r = await notifyResolvedFeedback({ github: gh, mail: null });
    expect(r).toEqual({ checked: 0, sent: 0, skipped: 0, failed: 0 });
  });
});

describe("opmaak en instellingen", () => {
  it("ontsnapt wat de gebruiker typte en laat alleen http(s)-links toe", () => {
    const m = resolvedMail({
      name: "Liv <b>de</b> Vries",
      kind: "feature",
      title: `<script>alert(1)</script> "titel"`,
      reference: "hb-12345678",
      issueUrl: "javascript:alert(1)",
      resolvedBy: "Iemand <img>",
      commitUrl: "https://github.com/x/y/commit/abc",
      commitSha: "abcdef1234",
      commitMessage: "<i>fix</i>",
      appUrl: "https://homebase.dashboard-exit.com",
    });
    expect(m.html).not.toContain("<script>");
    expect(m.html).not.toContain("<img>");
    expect(m.html).not.toContain("javascript:");
    expect(m.html).toContain("&lt;script&gt;");
    expect(m.text).toContain("Opgelost door: Iemand <img>");
    expect(m.text).toContain("https://github.com/x/y/commit/abc");
    expect(m.text.startsWith("Hoi Liv,")).toBe(true);
  });

  it("kiest Graph boven SMTP en valt terug op automation@", () => {
    expect(mailConfig({} as unknown as NodeJS.ProcessEnv)).toBeNull();
    expect(mailConfig({ SMTP_HOST: "smtp.office365.com", SMTP_USER: "automation@dutchtoysgroup.com" } as unknown as NodeJS.ProcessEnv)).toMatchObject({ via: "smtp", port: 587, secure: false, from: "automation@dutchtoysgroup.com" });
    expect(mailConfig({ SMTP_HOST: "h", SMTP_PORT: "465" } as unknown as NodeJS.ProcessEnv)).toMatchObject({ secure: true });
    expect(mailConfig({ SMTP_HOST: "h", MAIL_GRAPH_TENANT_ID: "t", MAIL_GRAPH_CLIENT_ID: "c", MAIL_GRAPH_CLIENT_SECRET: "s" } as unknown as NodeJS.ProcessEnv)).toMatchObject({ via: "graph", from: "automation@dutchtoysgroup.com" });
  });
});
