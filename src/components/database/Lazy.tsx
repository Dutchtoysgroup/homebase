"use client";

import { lazy, Suspense, type ComponentProps } from "react";
import { TableSkeleton } from "@/components/Skeletons";

/**
 * De database-onderdelen (tabel, bord, kalender, menu's, cellen) zijn groot. Via deze ingang komen ze alleen mee op
 * pagina's die ze echt tonen; een gewone tekstpagina laadt ze niet. Wel server-side gerenderd, dus de rijen staan er
 * meteen.
 */
// React.lazy behoudt de serverweergave en laat de browser de juiste bestanden ophalen.
// De preloadlijst van next/dynamic verwees hier bij een productiebuild naar ontbrekende chunks.
const Database = lazy(() => import("./DatabaseView").then(m => ({ default: m.DatabaseView })));
export function LazyDatabaseView(props: ComponentProps<typeof Database>) {
  return <Suspense fallback={<TableSkeleton rows={4} />}><Database {...props} /></Suspense>;
}

const RowProperties = lazy(() => import("./RowProperties").then(m => ({ default: m.RowProperties })));
export function LazyRowProperties(props: ComponentProps<typeof RowProperties>) {
  return <Suspense fallback={<div className="row-props" aria-busy="true" />}><RowProperties {...props} /></Suspense>;
}

const Subtasks = lazy(() => import("@/components/TodoSubtasks").then(m => ({ default: m.TodoSubtasks })));
export function LazyTodoSubtasks(props: ComponentProps<typeof Subtasks>) {
  return <Suspense fallback={null}><Subtasks {...props} /></Suspense>;
}

const Board = lazy(() => import("@/components/board/BoardView").then((m) => ({ default: m.BoardView })));
export function LazyBoardView(props: ComponentProps<typeof Board>) {
  // Een zelfstandig bord mag meteen in de eerste HTML. Een ingesloten bord mag de editor niet ophouden.
  if (props.header) return <Board {...props} />;
  return <Suspense fallback={<TableSkeleton rows={5} />}><Board {...props} /></Suspense>;
}
