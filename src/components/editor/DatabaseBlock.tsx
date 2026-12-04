"use client";

import { useEffect, useState } from "react";
import { getDatabaseData } from "@/app/actions";
import { DatabaseView } from "@/components/database/DatabaseView";
import { LazyBoardView as BoardView } from "@/components/database/Lazy";
import { TableSkeleton } from "@/components/Skeletons";
import type { DatabaseData } from "@/lib/databases";

/** Id van de ingelogde gebruiker, voor filters als "ben ik". Gezet door PageEditor. */
export const editorUser = { id: "" };

/**
 * Een database midden op een pagina. Een bord toont hier hetzelfde als op zijn eigen pagina (groepen, subitems,
 * tijdlijn), een gewone database de gekozen weergave. Eerst één keer laden om te weten welke van de twee het is;
 * daarna houdt het gekozen scherm de gegevens zelf bij.
 */
export function DatabaseBlockView({ databaseId, viewId }: { databaseId: string; viewId: string }) {
  const [data, setData] = useState<DatabaseData | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!databaseId) return;
    let stopped = false;
    setData(null);
    setFailed(false);
    getDatabaseData(databaseId, { lazyArchive: true })
      .then((d) => !stopped && setData(d))
      .catch(() => !stopped && setFailed(true));
    return () => {
      stopped = true;
    };
  }, [databaseId]);

  if (!databaseId) return <div className="db-block muted">Database ontbreekt.</div>;
  if (failed) {
    return (
      <div className="db-block" contentEditable={false}>
        <p className="db-error">Deze database kon niet geladen worden. Misschien heb je er geen toegang (meer) toe.</p>
      </div>
    );
  }
  if (!data) {
    return (
      <div className="db-block" contentEditable={false}>
        <TableSkeleton rows={4} />
      </div>
    );
  }
  return (
    <div className="db-block" contentEditable={false}>
      {data.schema.board ? (
        <BoardView databaseId={databaseId} initial={data} me={editorUser.id} />
      ) : (
        <DatabaseView databaseId={databaseId} initial={data} inline initialViewId={viewId || undefined} me={editorUser.id} />
      )}
    </div>
  );
}
