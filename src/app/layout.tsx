import type { Metadata, Viewport } from "next";
import { Changa_One, Inter } from "next/font/google";
import { cookies } from "next/headers";
import "./globals.css";
import { appearanceAttributes, CHROME_COLORS, parseAppearance, THEME_COOKIE } from "@/lib/theme";
import { ChunkReload } from "@/components/ChunkReload";
import { DesktopShell } from "@/components/DesktopShell";

// Zelfde fonts als het marketing dashboard: Inter voor alles, Changa One alleen voor het woordmerk.
const inter = Inter({ variable: "--font-inter", subsets: ["latin"], display: "swap" });
const changa = Changa_One({ variable: "--font-changa", subsets: ["latin"], weight: "400", display: "swap" });

export const metadata: Metadata = {
  title: { default: "Homebase", template: "%s · Homebase" },
  description: "Werkplek voor plannen, notuleren en ideeën uitwerken bij EXIT Toys",
};

const appearance = async () => parseAppearance((await cookies()).get(THEME_COOKIE)?.value);

export async function generateViewport(): Promise<Viewport> {
  const { theme } = await appearance();
  return {
    themeColor:
      theme === "systeem"
        ? [
            { media: "(prefers-color-scheme: light)", color: CHROME_COLORS.light },
            { media: "(prefers-color-scheme: dark)", color: CHROME_COLORS.dark },
          ]
        : theme === "donker" ? CHROME_COLORS.dark : CHROME_COLORS.light,
  };
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Licht of donker en het kleurschema (#49) staan al in de HTML, dus de pagina verspringt niet bij het laden.
  return (
    <html lang="nl" className={`${inter.variable} ${changa.variable}`} {...appearanceAttributes(await appearance())}>
      <body>
        <ChunkReload />
        <DesktopShell />
        {children}
      </body>
    </html>
  );
}
