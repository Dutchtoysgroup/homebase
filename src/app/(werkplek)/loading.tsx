import { Bone, EditorSkeleton } from "@/components/Skeletons";

/** Direct zichtbaar tijdens het laden van een pagina, zodat klikken in de zijbalk meteen reageert. */
export default function Loading() {
  return (
    <div aria-busy="true" aria-label="Laden" className="delayed">
      <div className="topbar"><Bone w={180} style={{ margin: 0 }} /><span className="spacer" /><Bone w={110} h={22} style={{ margin: 0, borderRadius: 11 }} /></div>
      <article className="page">
        <Bone w={44} h={44} style={{ borderRadius: 10, marginBottom: 16 }} />
        <Bone w="45%" h={38} style={{ marginBottom: 28 }} />
        <EditorSkeleton />
      </article>
    </div>
  );
}
