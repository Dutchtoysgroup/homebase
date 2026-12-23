"use client";

import { useEffect, useState } from "react";
import { getEmbeddedDatabase } from "@/app/actions";
import { LazyBoardView as BoardView, LazyDatabaseView as DatabaseView } from "@/components/database/Lazy";
import { useLab } from "@/components/Labs";
import { unpackBoard, type InitialBoard } from "@/lib/board-transfer";
import { isSubitemRow } from "@/lib/db-model";
import { BordVenster, useBijnaInBeeld } from "./BordVenster";
import { useHoogte } from "./useHoogte";
import { TableSkeleton } from "@/components/Skeletons";
import { pageFilterStore, usePageFilter } from "./page-filter-store";

/** Id van de ingelogde gebruiker, voor filters als "ben ik". Gezet door PageEditor. */
export const editorUser = { id: "" };

/**
 * Een database midden op een pagina. Een bord toont hier hetzelfde als op zijn eigen pagina (groepen, subitems,
 * tijdlijn), een gewone database de gekozen weergave. Eerst één keer laden om te weten welke van de twee het is;
 * daarna houdt het gekozen scherm de gegevens zelf bij.
 */
export function DatabaseBlockView({ databaseId, viewId }: { databaseId: string; viewId: string }) {
  const [screen, setData] = useState<Awaited<ReturnType<typeof getEmbeddedDatabase>> | null>(null);
  const data = screen?.data;
  const [failed, setFailed] = useState(false);

  // Labs (bord-venster): eerst wat je ziet, en het bord niet meteen in zijn volle lengte.
  const venster = useLab("bord-venster");
  const { ref, zichtbaar } = useBijnaInBeeld(venster);

  useEffect(() => {
    if (!databaseId || !zichtbaar) return;
    let stopped = false;
    setData(null);
    setFailed(false);
    getEmbeddedDatabase(databaseId)
      .then((d) => !stopped && setData(d))
      .catch(() => !stopped && setFailed(true));
    return () => {
      stopped = true;
    };
  }, [databaseId, zichtbaar]);

  // Gedeelde filters uit de kopregel van de pagina (4.8 punt 4).
  const pageFilter = usePageFilter();
  useEffect(() => {
    if (data) pageFilterStore.report({ id: databaseId, title: data.title, people: data.people });
  }, [data, databaseId]);

  // De ruimte van de vorige keer vrijhouden zolang het bord laadt (PB-1).
  const geladen = Boolean(screen && screen.data.id === databaseId);
  const { kader, inhoud } = useHoogte(databaseId && `bord:${databaseId}`, geladen);

  if (!databaseId) return <div className="db-block muted">Bord ontbreekt.</div>;
  if (failed) {
    return (
      <div className="db-block" contentEditable={false}>
        <p className="db-error">Dit bord kon niet geladen worden. Misschien heb je er geen toegang (meer) toe.</p>
      </div>
    );
  }
  if (!screen || screen.data.id !== databaseId) {
    return (
      <div ref={kader} className="db-block" contentEditable={false}>
        <div ref={inhoud}>
          <div ref={ref}><TableSkeleton rows={4} /></div>
        </div>
      </div>
    );
  }
  const bord = (
    <>
      {screen.kind === "board" ? (
        <BoardView key={databaseId} databaseId={databaseId} initial={screen.data} initialTable={screen.table} me={editorUser.id} pageFilter={pageFilter} />
      ) : (
        <DatabaseView databaseId={databaseId} initial={screen.data} inline initialViewId={viewId || undefined} me={editorUser.id} pageFilter={pageFilter} />
      )}
    </>
  );
  return (
    <div ref={kader} className="db-block" contentEditable={false}>
      <div ref={inhoud}>
        {venster ? <BordVenster key={databaseId} id={databaseId} aantal={aantalItems(screen.data)}>{bord}</BordVenster> : bord}
      </div>
    </div>
  );
}

/** Zoals op het bord geteld: subitems niet apart. */
function aantalItems(data: InitialBoard) {
  const { rows, schema } = unpackBoard(data);
  return rows.filter((r) => !isSubitemRow(schema, r.props)).length;
}
