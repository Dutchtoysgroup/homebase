import { latestDesktopRelease } from "@/lib/desktop";

export const revalidate = 600;

// Nieuwste versie van de desktop-apps, voor de versiemelding in de app en de downloadpagina.
export async function GET() {
  return Response.json(await latestDesktopRelease(), { headers: { "Cache-Control": "public, max-age=300" } });
}
