"use client";

import dynamic from "next/dynamic";
import { TableSkeleton } from "@/components/Skeletons";

/**
 * De database-onderdelen (tabel, bord, kalender, menu's, cellen) zijn groot. Via deze ingang komen ze alleen mee op
 * pagina's die ze echt tonen; een gewone tekstpagina laadt ze niet. Wel server-side gerenderd, dus de rijen staan er
 * meteen.
 */
export const LazyDatabaseView = dynamic(() => import("./DatabaseView").then((m) => m.DatabaseView), {
  loading: () => <TableSkeleton rows={4} />,
});

export const LazyRowProperties = dynamic(() => import("./RowProperties").then((m) => m.RowProperties), {
  loading: () => <div className="row-props" aria-busy="true" />,
});

export const LazyBoardView = dynamic(() => import("@/components/board/BoardView").then((m) => m.BoardView), {
  loading: () => <TableSkeleton rows={5} />,
});
