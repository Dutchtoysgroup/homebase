"use client";

import { t } from "@/lib/teksten";
import { useUnreadCount } from "@/lib/unread-client";

/** De teller bij Inbox in de zijbalk (besluit 35, IB-8): hetzelfde getal als de bel. */
export function InboxCount({ initial }: { initial: number }) {
  const n = useUnreadCount(initial);
  if (!n) return null;
  return (
    <span className="side-count" aria-label={t("teller.inbox", { n })} title={t("teller.inbox", { n })}>
      {n > 99 ? "99+" : n}
    </span>
  );
}
