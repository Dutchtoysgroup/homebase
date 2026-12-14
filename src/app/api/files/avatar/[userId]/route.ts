import { routeUser } from "@/lib/session";
import { readAvatar } from "@/lib/avatars";

/** De profielfoto van een collega. Voor iedereen die is ingelogd, net als de naam. */
export async function GET(req: Request, { params }: { params: Promise<{ userId: string }> }) {
  const { userId } = await params;
  if (!(await routeUser(req))) return new Response("Log opnieuw in.", { status: 401 });
  const avatar = /^[0-9a-f-]{36}$/i.test(userId) ? await readAvatar(userId) : null;
  if (!avatar) return new Response("Niet gevonden", { status: 404 });
  const current = new URL(req.url).searchParams.get("v") === avatar.version;
  return new Response(new Uint8Array(avatar.data), {
    headers: {
      "Content-Type": avatar.contentType,
      "Content-Length": String(avatar.data.byteLength),
      // Met de juiste versie in het adres verandert de inhoud nooit meer.
      "Cache-Control": current ? "private, max-age=31536000, immutable" : "private, no-cache",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "sandbox; default-src 'none'",
    },
  });
}
