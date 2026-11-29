import { openApi } from "@/lib/api/openapi";
import { json } from "@/lib/api/http";

export const dynamic = "force-dynamic";

export async function GET() {
  return json(openApi(process.env.AUTH_URL ?? "https://homebase.dashboard-exit.com"));
}
