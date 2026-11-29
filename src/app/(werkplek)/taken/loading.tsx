import { Bone, HeadSkeleton, ListSkeleton } from "@/components/Skeletons";

export default function Loading() {
  return (
    <article className="page page-plain delayed" aria-busy="true" aria-label="Laden">
      <HeadSkeleton title="30%" />
      <div className="row" style={{ gap: 8, marginBottom: 14 }}>
        {[86, 78, 92, 70].map((w, i) => <Bone key={i} w={w} h={30} style={{ margin: 0, borderRadius: 8 }} />)}
      </div>
      <Bone h={40} style={{ borderRadius: 10, marginBottom: 16 }} />
      <ListSkeleton rows={6} />
    </article>
  );
}
