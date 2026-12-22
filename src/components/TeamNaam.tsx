"use client";

import { usePathname } from "next/navigation";
import { t } from "@/lib/teksten";
import { WorkspaceLink } from "./Preload";

/** De naam van een team in de zijbalk (V3): opent het teamoverzicht, en is gemarkeerd als je daar bent (NAV-12). */
export function TeamNaam({ id, name, icon }: { id: string; name: string; icon: string | null }) {
  const href = `/ruimte/${id}`;
  return (
    <WorkspaceLink href={href} className="side-section-name" title={t("teamOverzicht.titel")} aria-current={usePathname() === href ? "page" : undefined}>
      {icon && <span className="side-section-icon" aria-hidden>{icon}</span>}{name}
    </WorkspaceLink>
  );
}
