import { Bone, HeadSkeleton, TableSkeleton } from "@/components/Skeletons";

export default function Loading() {
  return (
    <article className="page page-plain delayed" aria-busy="true" aria-label="Laden">
      <HeadSkeleton title="22%" />
      <div className="row" style={{ gap: 12, marginBottom: 24 }}>
        {[0, 1, 2].map((i) => <Bone key={i} w={150} h={64} style={{ margin: 0, borderRadius: 10 }} />)}
      </div>
      <Bone w="20%" h={18} style={{ marginBottom: 12 }} />
      <TableSkeleton rows={4} cols={5} />
    </article>
  );
}
