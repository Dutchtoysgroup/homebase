"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Menu, X } from "lucide-react";
import { HomebaseMark } from "./Logo";
import { NotificationBell } from "./NotificationBell";

/** Op een smal scherm staat de zijbalk achter een menuknop; hij klapt weer dicht zodra je naar een andere pagina gaat. */
export function MobileNav() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    document.body.toggleAttribute("data-nav-open", open);
    return () => document.body.removeAttribute("data-nav-open");
  }, [open]);

  return (
    <header className="mobile-bar">
      <Link href="/" className="brand" aria-label="Homebase, naar je werkplek">
        <HomebaseMark size={22} title="" />
        <span>Homebase</span>
      </Link>
      <span className="spacer" />
      <NotificationBell />
      <button type="button" className="icon-btn menu-btn" aria-expanded={open} aria-label={open ? "Menu sluiten" : "Menu openen"} onClick={() => setOpen((o) => !o)}>
        {open ? <X aria-hidden /> : <Menu aria-hidden />}
      </button>
    </header>
  );
}
