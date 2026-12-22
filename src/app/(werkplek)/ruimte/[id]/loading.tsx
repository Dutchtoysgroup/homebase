import { Bone, HeadSkeleton, ListSkeleton } from "@/components/Skeletons";

export default function Loading() {
  return (
    <>
    <header className="topbar" aria-hidden />
    <article className="page page-plain delayed" aria-busy="true" aria-label="Laden">
      <HeadSkeleton title="34%" />
      <Bone w="20%" h={18} style={{ marginBottom: 12 }} />
      <ListSkeleton rows={4} />
    </article>
    </>
  );
}
