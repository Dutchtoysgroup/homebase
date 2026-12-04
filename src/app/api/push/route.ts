import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { AccessError, getUser } from "@/lib/access";
import { pushPublicKey, subscribePush, unsubscribePush } from "@/lib/push";

export const dynamic = "force-dynamic";

/**
 * Pushmeldingen op dit apparaat (R23). GET geeft de openbare sleutel, POST meldt het abonnement van de browser aan,
 * DELETE meldt het af. Alleen voor wie ingelogd is; je kunt alleen je eigen apparaten afmelden.
 */
async function currentUser() {
  const session = await auth();
  const user = session?.user?.id ? await getUser(session.user.id) : undefined;
  return user?.active ? user : null;
}

const noStore = { "Cache-Control": "no-store" };

/** Alleen vanaf Homebase zelf aan- of afmelden (de sessiecookie is al SameSite, dit is een tweede slot). */
function sameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  return !origin || origin === new URL(req.url).origin || req.headers.get("sec-fetch-site") === "same-origin";
}

export async function GET() {
  if (!(await currentUser())) return NextResponse.json({ error: "Log opnieuw in." }, { status: 401 });
  return NextResponse.json({ publicKey: await pushPublicKey() }, { headers: noStore });
}

export async function POST(req: Request) {
  if (!sameOrigin(req)) return NextResponse.json({ error: "Niet toegestaan." }, { status: 403 });
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Log opnieuw in." }, { status: 401 });
  try {
    const body = await req.json().catch(() => null);
    const device = await subscribePush(user, body?.subscription, req.headers.get("user-agent"));
    return NextResponse.json({ ok: true, device }, { headers: noStore });
  } catch (e) {
    if (e instanceof AccessError) return NextResponse.json({ error: e.message }, { status: 400 });
    throw e;
  }
}

export async function DELETE(req: Request) {
  if (!sameOrigin(req)) return NextResponse.json({ error: "Niet toegestaan." }, { status: 403 });
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Log opnieuw in." }, { status: 401 });
  const body = await req.json().catch(() => null);
  const endpoint = typeof body?.endpoint === "string" ? body.endpoint : undefined;
  const id = typeof body?.id === "string" && /^[0-9a-f-]{36}$/i.test(body.id) ? body.id : undefined;
  const removed = await unsubscribePush(user, { endpoint, id });
  return NextResponse.json({ ok: true, removed }, { headers: noStore });
}
