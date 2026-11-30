"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/instellingen", label: "Algemeen" },
  { href: "/instellingen/importeren", label: "Importeren uit Notion" },
  { href: "/instellingen/api", label: "API en MCP" },
];
const ADMIN_TAB = { href: "/instellingen/beheer", label: "Beheer" };

/** Tabbladen bovenaan Instellingen. Beheer zie je alleen als beheerder (de pagina controleert dat ook zelf). */
export function SettingsTabs({ isAdmin }: { isAdmin: boolean }) {
  const pathname = usePathname();
  const tabs = isAdmin ? [...TABS, ADMIN_TAB] : TABS;
  return (
    <nav className="tabs settings-tabs" aria-label="Instellingen">
      {tabs.map((t) => {
        const active = t.href === "/instellingen" ? pathname === t.href : pathname === t.href || pathname.startsWith(t.href + "/");
        return (
          <Link key={t.href} href={t.href} className="tab" aria-current={active ? "page" : undefined}>
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
