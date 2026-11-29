import { Bone, HeadSkeleton, ListSkeleton } from "@/components/Skeletons";

export default function Loading() {
  return (
    <article className="page page-plain delayed" aria-busy="true" aria-label="Laden">
      <HeadSkeleton title="22%" sub={false} />
      <Bone h={42} style={{ borderRadius: 10, marginBottom: 16 }} />
      <ListSkeleton rows={5} meta={false} />
    </article>
  );
}
