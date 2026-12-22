"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Inbox, ListChecks, Menu, NotebookText, Plus, X } from "lucide-react";
import { useLab } from "@/components/Labs";
import { WorkspaceLink } from "@/components/Preload";
import { t } from "@/lib/teksten";
import { useUnreadCount } from "@/lib/unread-client";
import { MENU_EVENT } from "./MobileNav";

/**
 * De onderbalk op een telefoon (Labs, besluit 36): de plekken waar je het vaakst heen gaat, binnen bereik van je duim.
 * Menu opent dezelfde zijbalk als de knop bovenin. Op een breder scherm bestaat hij niet.
 */
export function Onderbalk({ initialUnread }: { initialUnread: number }) {
  const aan = useLab("mobiel-duim");
  const pathname = usePathname();
  const unread = useUnreadCount(initialUnread);
  const [menu, setMenu] = useState(false);
  useEffect(() => {
    if (!aan) return;
    const kijk = () => setMenu(document.body.hasAttribute("data-nav-open"));
    const o = new MutationObserver(kijk);
    o.observe(document.body, { attributes: true, attributeFilter: ["data-nav-open"] });
    return () => o.disconnect();
  }, [aan]);
  if (!aan) return null;
  const op = (href: string) => (!menu && (pathname === href || pathname.startsWith(href + "/")) ? "page" as const : undefined);
  return (
    <nav className="onderbalk" aria-label={t("onderbalk.naam")}>
      <WorkspaceLink href="/mijn-werk" aria-current={op("/mijn-werk")}><ListChecks aria-hidden /><span>{t("onderbalk.mijnWerk")}</span></WorkspaceLink>
      <WorkspaceLink href="/inbox" aria-current={op("/inbox")} aria-label={unread ? `${t("onderbalk.inbox")}, ${t("teller.inbox", { n: unread })}` : undefined}>
        <span className="onderbalk-icoon"><Inbox aria-hidden />{unread > 0 && <span className="bell-count" aria-hidden>{unread > 99 ? "99+" : unread}</span>}</span><span>{t("onderbalk.inbox")}</span>
      </WorkspaceLink>
      <WorkspaceLink href={`/vastleggen?terug=${encodeURIComponent(pathname)}`} className="onderbalk-plus" aria-label={t("onderbalk.vastleggen")}><span><Plus aria-hidden /></span></WorkspaceLink>
      <WorkspaceLink href="/notities" aria-current={op("/notities")}><NotebookText aria-hidden /><span>{t("onderbalk.notities")}</span></WorkspaceLink>
      <button type="button" aria-expanded={menu} onClick={() => window.dispatchEvent(new Event(MENU_EVENT))}>{menu ? <X aria-hidden /> : <Menu aria-hidden />}<span>{t("onderbalk.menu")}</span></button>
    </nav>
  );
}
