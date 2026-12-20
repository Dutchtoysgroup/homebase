import { Bone } from "@/components/Skeletons";
import { InboxSkeleton } from "@/components/Inbox";
import { t } from "@/lib/teksten";

/** De Inbox laadt (F2): kop, tabbladen en meldingen in hun echte maat. */
export default function Loading() {
  return (
    <article className="page page-plain inbox-page delayed" aria-busy="true" aria-label={t("staat.laden")}>
      <header className="page-head">
        <Bone w="18%" h={34} style={{ margin: 0 }} />
        <Bone w="88%" h={14} style={{ margin: "4px 0" }} />
        <Bone w="30%" h={14} style={{ margin: "4px 0" }} />
        <span className="skel-smal"><Bone w="60%" h={14} style={{ margin: "4px 0" }} /></span>
      </header>
      <div className="inbox-bar inbox-skel-bar"><Bone w="min(380px, 100%)" h={32} style={{ borderRadius: 10, margin: 0 }} /></div>
      <InboxSkeleton />
    </article>
  );
}
