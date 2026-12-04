import { calendarFeedIcs, userForFeedToken } from "@/lib/agenda-feed";

/** Persoonlijke agendafeed (R42), zonder inlogcookie: het geheim zit in de link. Zie src/lib/agenda-feed.ts. */
export async function GET(_req: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  const user = await userForFeedToken(token.replace(/\.ics$/i, ""));
  if (!user) return new Response("Deze agendalink werkt niet (meer). Maak in Homebase bij Instellingen een nieuwe.", { status: 404 });
  return new Response(await calendarFeedIcs(user), {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'inline; filename="homebase.ics"',
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
