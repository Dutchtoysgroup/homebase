/** Direct zichtbaar tijdens het laden van een pagina, zodat klikken in de zijbalk meteen reageert. */
export default function Loading() {
  return (
    <div aria-busy="true" aria-label="Laden">
      <div className="topbar"><span className="skeleton" style={{ width: 180, height: 14 }} /></div>
      <article className="page">
        <span className="skeleton" style={{ width: "45%", height: 38, marginBottom: 28 }} />
        <span className="skeleton" style={{ width: "92%" }} />
        <span className="skeleton" style={{ width: "84%" }} />
        <span className="skeleton" style={{ width: "88%" }} />
        <span className="skeleton" style={{ width: "60%" }} />
      </article>
    </div>
  );
}
