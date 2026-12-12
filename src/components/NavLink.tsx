"use client";

import { WorkspaceLink } from "@/components/Preload";
import { usePathname } from "next/navigation";

/** Link in de zijbalk die zichzelf markeert als de huidige pagina. */
export function NavLink({ href, className, children }: { href: string; className?: string; children: React.ReactNode }) {
  const pathname = usePathname();
  const active = pathname === href || (href !== "/" && pathname.startsWith(href + "/"));
  return (
    <WorkspaceLink href={href} className={"side-link" + (className ? " " + className : "")} aria-current={active ? "page" : undefined}>
      {children}
    </WorkspaceLink>
  );
}
