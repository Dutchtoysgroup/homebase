import { cookies } from "next/headers";
import { requireUser } from "@/lib/session";
import { Inbox } from "@/components/Inbox";
import { InboxNul } from "@/components/inbox/InboxNul";
import { AfhandelenKnop } from "@/components/EvenAfhandelen";
import { LabsLabel } from "@/components/Labs";
import { labVoor } from "@/lib/labs";
import { LAB, type InboxWeergave } from "@/lib/inbox-nul-model";
import { t } from "@/lib/teksten";

export const metadata = { title: "Inbox" };

const WEERGAVE: Record<string, InboxWeergave> = { later: "later", afgehandeld: "done", mentions: "mentions", assigned: "assigned", saved: "saved" };

/**
 * De inbox (4.5): alle meldingen met tabbladen, direct antwoorden op een update, en bewaren voor later. Met de
 * Labs-flag `inbox-naar-nul` de nieuwe Inbox (docs/ux-visie.md 4.1): de server kiest, en geeft de eerste lijst mee,
 * zodat er geen skelet staat bij binnenkomst (IB-10).
 */
export default async function InboxPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const user = await requireUser();
  const { tab } = await searchParams;
  if (await labVoor(user, LAB).catch(() => false)) {
    const { haalInbox, vandaagInMijnWerk } = await import("@/lib/inbox-nul");
    const weergave = WEERGAVE[tab ?? ""] ?? "todo";
    // Lukt de eerste lijst niet, dan staat "Opnieuw proberen" in de lijst zelf, met de rest van de pagina er gewoon bij.
    const [initial, jar] = await Promise.all([
      haalInbox(user, { weergave }).catch((e) => {
        console.error("Inbox naar nul: eerste lijst", e);
        return null;
      }),
      cookies(),
    ]);
    const vandaag = weergave === "todo" && initial && !initial.regels.length ? await vandaagInMijnWerk(user).catch(() => null) : null;
    return (
      <article className="page page-plain inbox-page inul-pagina">
        <header className="page-head inul-kop">
          <h1>
            {t("inbox.titel")} <LabsLabel />
          </h1>
          <p className="muted">{t("inboxNul.intro")}</p>
          {weergave === "todo" && <AfhandelenKnop n={initial?.tellers.todo ?? 0} />}
        </header>
        <InboxNul initial={initial} begin={weergave} labsRegel={!jar.get("hb-labs-inbox-gezien")} vandaag={vandaag} />
      </article>
    );
  }
  const initialTab = tab === "mentions" || tab === "assigned" || tab === "saved" ? tab : "all";
  // De eerste lijst gaat mee (IB-10): geen skelet bij binnenkomst. Lukt het niet, dan haalt de Inbox hem zelf op.
  const { listNotifications, unreadPerTab } = await import("@/lib/notifications");
  const initial = await Promise.all([listNotifications(user, 40, { tab: initialTab, unreadOnly: false }), unreadPerTab(user)])
    .then(([items, counts]) => ({ items, counts }), () => null);
  return (
    <article className="page page-plain inbox-page">
      <header className="page-head">
        <h1>{t("inbox.titel")}</h1>
        <p className="muted">{t("inbox.intro")}</p>
        <AfhandelenKnop n={initial?.counts.all ?? 0} />
      </header>
      <Inbox initialTab={initialTab} initial={initial} />
    </article>
  );
}
