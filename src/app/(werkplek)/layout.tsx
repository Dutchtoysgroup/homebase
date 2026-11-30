import { cookies } from "next/headers";
import type { CSSProperties } from "react";
import { CommandPalette } from "@/components/CommandPalette";
import { MobileNav } from "@/components/MobileNav";
import { Sidebar } from "@/components/Sidebar";
import { SidebarResizer } from "@/components/SidebarResizer";
import { PreloadEditor } from "@/components/Preload";
import { DesktopUpdate } from "@/components/DesktopUpdate";
import { Toaster } from "@/components/Toast";
import { requireUser } from "@/lib/session";
import { SIDEBAR_COOKIE, clampSidebarWidth } from "@/lib/sidebar-width";

export default async function WerkplekLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const sidebarWidth = clampSidebarWidth((await cookies()).get(SIDEBAR_COOKIE)?.value);
  return (
    <div className="shell" style={{ "--sidebar-w": `${sidebarWidth}px` } as CSSProperties}>
      <MobileNav />
      <CommandPalette />
      <Toaster />
      <PreloadEditor />
      <Sidebar user={user} />
      <SidebarResizer initial={sidebarWidth} />
      <div className="main">
        <DesktopUpdate />
        {children}
      </div>
    </div>
  );
}
