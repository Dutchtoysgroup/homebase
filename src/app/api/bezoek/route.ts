import { NextResponse } from "next/server";
import { z } from "zod";
import { AccessError } from "@/lib/access";
import { routeUser } from "@/lib/session";
import { noteerBezoek } from "@/lib/zijbalk-gebruik";

const invoer = z.object({ pageId: z.uuid() });

/** Je opende een bord of pagina, voor je eigen zijbalk (src/lib/zijbalk-gebruik.ts). */
export async function POST(req: Request) {
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(req.url).origin && req.headers.get("sec-fetch-site") !== "same-origin") {
    return NextResponse.json({ error: "Niet toegestaan." }, { status: 403 });
  }
  const user = await routeUser(req);
  if (!user) return NextResponse.json({ error: "Log opnieuw in." }, { status: 401 });
  const body = invoer.safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Onbekende pagina." }, { status: 400 });
  try {
    await noteerBezoek(user, body.data.pageId);
  } catch (e) {
    // Weg of geen toegang meer: dan valt er niets te onthouden.
    if (!(e instanceof AccessError)) throw e;
  }
  return new NextResponse(null, { status: 204 });
}
