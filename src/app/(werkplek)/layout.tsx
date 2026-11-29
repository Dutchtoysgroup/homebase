import { CommandPalette } from "@/components/CommandPalette";
import { MobileNav } from "@/components/MobileNav";
import { Sidebar } from "@/components/Sidebar";
import { PreloadEditor } from "@/components/Preload";
import { DesktopUpdate } from "@/components/DesktopUpdate";
import { requireUser } from "@/lib/session";

export default async function WerkplekLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  return (
    <div className="shell">
      <MobileNav />
      <CommandPalette />
      <PreloadEditor />
      <Sidebar user={user} />
      <div className="main">
        <DesktopUpdate />
        {children}
      </div>
    </div>
  );
}
