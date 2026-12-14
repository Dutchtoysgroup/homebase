import { HeadSkeleton, ListSkeleton } from "@/components/Skeletons";

export default function Loading() {
  return (
    <article className="page page-plain delayed" aria-busy="true" aria-label="Laden">
      <HeadSkeleton title="28%" />
      <ListSkeleton rows={4} />
    </article>
  );
}
