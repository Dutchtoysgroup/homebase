import { Bone, ListSkeleton } from "@/components/Skeletons";

export default function Loading() {
  return (
    <article className="page page-plain delayed" aria-busy="true" aria-label="Laden">
      <header className="page-head">
        <Bone w="16%" h={34} style={{ margin: 0 }} />
        <Bone w="94%" h={14} style={{ margin: "4px 0" }} />
        <Bone w="52%" h={14} style={{ margin: "4px 0" }} />
      </header>
      <ListSkeleton rows={4} />
    </article>
  );
}
