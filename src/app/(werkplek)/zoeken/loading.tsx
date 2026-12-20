import { Bone, HeadSkeleton, ListSkeleton } from "@/components/Skeletons";

export default function Loading() {
  return (
    <article className="page page-plain delayed" aria-busy="true" aria-label="Laden">
      <HeadSkeleton title="22%" sub={false} />
      <Bone h={44} style={{ borderRadius: 12, margin: 0 }} />
      <Bone w={90} h={12} style={{ margin: "20px 2px 12px" }} />
      <ListSkeleton rows={5} meta={false} />
    </article>
  );
}
