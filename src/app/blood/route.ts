import { cookies } from "next/headers";
import { auth, entraEnabled } from "@/auth";
import { parseAppearance, THEME_COOKIE } from "@/lib/theme";
import documents from "./ui.generated.json";

// A static toolbar with an independently authenticated workspace. Never cache
// a signed-in response or any user state. Only the validated theme is inserted.
export async function GET() {
  const [session, jar] = await Promise.all([auth(), cookies()]);
  const { theme } = parseAppearance(jar.get(THEME_COOKIE)?.value);
  const page = session?.user?.id ? documents.app : entraEnabled ? documents.microsoft : documents.login;
  return new Response(page.html.replace('data-thema="systeem"', 'data-thema="' + theme + '"'), {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": [
        "default-src 'self'", "base-uri 'none'", "object-src 'none'", "frame-ancestors 'self'",
        "script-src '" + page.scriptHash + "' 'wasm-unsafe-eval'",
        "style-src '" + page.styleHash + "'",
      ].join("; "),
    },
  });
}
