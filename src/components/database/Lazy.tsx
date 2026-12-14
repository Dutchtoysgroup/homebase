"use client";

import dynamic from "next/dynamic";
import { lazy, Suspense, type ComponentProps } from "react";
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

export const LazyTodoSubtasks = dynamic(() => import("@/components/TodoSubtasks").then((m) => m.TodoSubtasks), { loading: () => null });

// React.lazy houdt de serverweergave en laat de browser zelf de juiste bordbundel ophalen.
const Board = lazy(() => import("@/components/board/BoardView").then((m) => ({ default: m.BoardView })));
export function LazyBoardView(props: ComponentProps<typeof Board>) {
  // Een zelfstandig bord mag meteen in de eerste HTML. Een ingesloten bord mag de editor niet ophouden.
  if (props.header) return <Board {...props} />;
  return <Suspense fallback={<TableSkeleton rows={5} />}><Board {...props} /></Suspense>;
}
