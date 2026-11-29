import { Bone, HeadSkeleton, TableSkeleton } from "@/components/Skeletons";

export default function Loading() {
  return (
    <article className="page page-plain delayed" aria-busy="true" aria-label="Laden">
      <HeadSkeleton title="26%" />
      <Bone h={70} style={{ borderRadius: 10, marginBottom: 24 }} />
      <TableSkeleton rows={2} cols={5} />
    </article>
  );
}
