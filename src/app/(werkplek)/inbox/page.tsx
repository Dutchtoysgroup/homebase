import { requireUser } from "@/lib/session";
import { Inbox } from "@/components/Inbox";
import { t } from "@/lib/teksten";

export const metadata = { title: "Inbox" };

/** De inbox (4.5): alle meldingen met tabbladen, direct antwoorden op een update, en bewaren voor later. */
export default async function InboxPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  await requireUser();
  const { tab } = await searchParams;
  return (
    <article className="page page-plain inbox-page">
      <header className="page-head">
        <h1>{t("inbox.titel")}</h1>
        <p className="muted">{t("inbox.intro")}</p>
      </header>
      <Inbox initialTab={tab === "mentions" || tab === "assigned" || tab === "saved" ? tab : "all"} />
    </article>
  );
}
