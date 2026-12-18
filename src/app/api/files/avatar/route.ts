import { NextResponse } from "next/server";
import { routeUser } from "@/lib/session";
import { AccessError } from "@/lib/access";
import { removeAvatar, setAvatar } from "@/lib/avatars";
import { t } from "@/lib/teksten";

/** Je eigen profielfoto (#45): POST met "file" zet hem, DELETE haalt hem weg. */
export async function POST(req: Request) {
  const user = await routeUser(req);
  if (!user) return NextResponse.json({ error: "Log opnieuw in." }, { status: 401 });
  const file = (await req.formData().catch(() => null))?.get("file");
  if (!file || typeof file === "string") return NextResponse.json({ error: t("profielfoto.onleesbaar") }, { status: 400 });
  try {
    return NextResponse.json(await setAvatar(user, file));
  } catch (e) {
    if (e instanceof AccessError) return NextResponse.json({ error: e.message }, { status: 400 });
    throw e;
  }
}

export async function DELETE(req: Request) {
  const user = await routeUser(req);
  if (!user) return NextResponse.json({ error: "Log opnieuw in." }, { status: 401 });
  await removeAvatar(user);
  return NextResponse.json({ ok: true });
}
