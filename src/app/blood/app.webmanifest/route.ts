import { t } from "@/lib/teksten";

export const dynamic = "force-static";

export function GET() {
  return Response.json({
    id: "/blood", name: t("blood.naam"), short_name: t("blood.naam"),
    description: t("blood.uitleg"), lang: "nl", start_url: "/blood", scope: "/blood",
    display: "standalone", background_color: "#faf7f7", theme_color: "#b91332",
    icons: [192, 512].map(size => ({ src: `/blood/icon-${size}.png`, sizes: `${size}x${size}`, type: "image/png" })),
  }, { headers: { "Content-Type": "application/manifest+json" } });
}
