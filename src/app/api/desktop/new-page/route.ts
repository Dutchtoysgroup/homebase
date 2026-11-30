import { revalidatePath } from "next/cache";
import { json } from "@/lib/api/http";
import { createPage, ensurePrivateSpace } from "@/lib/access";
import { desktopUser } from "@/lib/desktop-session";

export const dynamic = "force-dynamic";

/** "Nieuwe pagina" uit de menubalk van de desktop-app: een lege pagina in je privé-ruimte. */
export async function POST(req: Request) {
  const user = await desktopUser(req);
  if (!user) return json({ error: "Niet ingelogd." }, 401);
  const page = await createPage(user, { spaceId: (await ensurePrivateSpace(user)).id });
  revalidatePath("/", "layout");
  return json({ href: `/p/${page.id}` });
}
