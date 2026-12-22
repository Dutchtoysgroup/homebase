import { openItem } from "@/components/ItemPanel";
import type { InboxRegel } from "@/lib/inbox-nul-model";
import { notificationHref } from "@/lib/notification-text";

/** Openen waar een Inbox-regel over gaat: een item in het paneel, de rest op zijn eigen adres. */
export function openRegel(regel: InboxRegel, ga: (href: string) => void) {
  const n = regel.meldingen[0];
  if (!n) return;
  const paneelKan = regel.pageId && (regel.itemOf || (n.kind === "reminder" && typeof n.details?.database === "string" && n.details?.note !== true));
  if (paneelKan) return openItem(regel.pageId!, Boolean(regel.soorten.update || regel.soorten.vermelding));
  const href = notificationHref(n);
  if (href) ga(href);
}
