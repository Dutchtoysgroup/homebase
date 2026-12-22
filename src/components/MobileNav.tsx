"use client";

import { t } from "@/lib/teksten";
import { WorkspaceLink } from "@/components/Preload";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Menu, X } from "lucide-react";
import { HomebaseMark } from "./Logo";
import { NotificationBell } from "./NotificationBell";
import { actiefInBeeld } from "./ActiefInBeeld";

/** De onderbalk (Labs) opent en sluit hetzelfde menu. */
export const MENU_EVENT = "homebase:menu";

/** Op een smal scherm staat de zijbalk achter een menuknop; hij klapt weer dicht zodra je naar een andere pagina gaat. */
export function MobileNav({ initialUnread }: { initialUnread: number }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    const klap = () => setOpen((o) => !o);
    window.addEventListener(MENU_EVENT, klap);
    return () => window.removeEventListener(MENU_EVENT, klap);
  }, []);
  useEffect(() => {
    document.body.toggleAttribute("data-nav-open", open);
    if (!open) return;
    actiefInBeeld();
    // Een link naar het scherm waar je al bent (zoals een andere lijst in Notities) sluit het menu ook.
    const klik = (e: MouseEvent) => {
      const a = (e.target as Element).closest?.<HTMLAnchorElement>(".sidebar a[href]");
      if (a && a.pathname === window.location.pathname) setOpen(false);
    };
    document.addEventListener("click", klik);
    return () => {
      document.removeEventListener("click", klik);
      document.body.removeAttribute("data-nav-open");
    };
  }, [open]);

  return (
    <header className="mobile-bar">
      <WorkspaceLink href="/mijn-werk" className="brand" aria-label={t("navigatie.home")}>
        <HomebaseMark size={22} title="" />
        <span>Homebase</span>
      </WorkspaceLink>
      <span className="spacer" />
      <NotificationBell initialUnread={initialUnread} />
      <button type="button" className="icon-btn menu-btn" aria-expanded={open} aria-label={open ? "Menu sluiten" : "Menu openen"} onClick={() => setOpen((o) => !o)}>
        {open ? <X aria-hidden /> : <Menu aria-hidden />}
      </button>
    </header>
  );
}
