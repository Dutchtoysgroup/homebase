import { Bone } from "@/components/Skeletons";
import { t } from "@/lib/teksten";

/** Even afhandelen laadt: de kop en één kaart in hun echte maat. */
export default function Loading() {
  return (
    <article className="page page-plain afh delayed" aria-busy="true" aria-label={t("staat.laden")}>
      <Bone w="46%" h={24} style={{ margin: "0 0 14px" }} />
      <Bone w="100%" h={4} style={{ margin: "0 0 14px" }} />
      <Bone w="100%" h={190} style={{ margin: 0, borderRadius: 14 }} />
    </article>
  );
}
