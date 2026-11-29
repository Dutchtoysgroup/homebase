import type { Metadata, Viewport } from "next";
import { Changa_One, Inter } from "next/font/google";
import "./globals.css";
import { ChunkReload } from "@/components/ChunkReload";
import { DesktopShell } from "@/components/DesktopShell";

// Zelfde fonts als het marketing dashboard: Inter voor alles, Changa One alleen voor het woordmerk.
const inter = Inter({ variable: "--font-inter", subsets: ["latin"], display: "swap" });
const changa = Changa_One({ variable: "--font-changa", subsets: ["latin"], weight: "400", display: "swap" });

export const metadata: Metadata = {
  title: { default: "Homebase", template: "%s · Homebase" },
  description: "Werkplek voor plannen, notuleren en ideeën uitwerken bij EXIT Toys",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f6f8f2" },
    { media: "(prefers-color-scheme: dark)", color: "#16191a" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="nl" className={`${inter.variable} ${changa.variable}`}>
      <body>
        <ChunkReload />
        <DesktopShell />
        {children}
      </body>
    </html>
  );
}
