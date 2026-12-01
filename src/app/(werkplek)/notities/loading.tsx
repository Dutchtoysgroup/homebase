import { Bone, ListSkeleton } from "@/components/Skeletons";

export default function Loading() {
  return (
    <article className="notes-page delayed" aria-busy="true" aria-label="Laden">
      <div className="tt tt-full">
        <div className="tt-side"><ListSkeleton rows={6} /></div>
        <div className="tt-middle" style={{ padding: 12 }}>
          <Bone h={36} style={{ borderRadius: 9, marginBottom: 10 }} />
          <ListSkeleton rows={8} />
        </div>
        <div className="tt-detail" />
      </div>
    </article>
  );
}
