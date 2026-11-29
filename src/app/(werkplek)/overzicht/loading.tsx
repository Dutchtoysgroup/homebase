import { Bone, HeadSkeleton, SkeletonLines } from "@/components/Skeletons";

export default function Loading() {
  return (
    <article className="page page-plain page-wide delayed" aria-busy="true" aria-label="Laden">
      <HeadSkeleton title="42%" />
      <div className="overview">
        {[0, 1, 2, 3].map((i) => (
          <section className="widget" key={i}>
            <header className="widget-head"><Bone w="40%" h={16} style={{ margin: 0 }} /></header>
            <div className="widget-skeleton"><SkeletonLines count={4} start={i} /></div>
          </section>
        ))}
      </div>
    </article>
  );
}
