"use client";

import { Database } from "lucide-react";
import { WorkspaceLink } from "@/components/Preload";
import { useCallback, useMemo, useState } from "react";
import { notesViewOf } from "@/lib/db-model";
import type { DatabaseData } from "@/lib/databases";
import type { ListSnapshot } from "@/lib/list-snapshot";
import { useListSnapshot } from "@/components/useListSnapshot";
import { unpackBoard, type InitialBoard } from "@/lib/board-transfer";
import { CALENDAR_LIST, TODO_LIST, type NoteItem } from "@/lib/notes-model";
import { getAssignedTasks, getSharedNotes, refreshPersonalNotes, setShowAssigned, setTodoItem } from "@/app/actions";
import { TickTickView, type AssignedSource, type ItemLinksSource, type NotesProps, type SharedSource, type TodoSource } from "./TickTickView";
import { t } from "@/lib/teksten";
import { useDatabase, type DatabaseApi } from "./useDatabase";
import { showToast } from "@/components/Toast";

const EMPTY = "00000000-0000-0000-0000-000000000000";

// Bij dezelfde gedeelde notities de bestaande verwijzingen behouden.
function keepIfEqual<T>(before: T, next: T): T {
  return JSON.stringify(before) === JSON.stringify(next) ? before : next;
}

/**
 * Het scherm Notities & taken: je Notities, (bij oudere werkplekken) je To Do en Kalender en taken, en de taken die je
 * op borden en in gedeelde databases zijn toegewezen. Alles wordt bijgehouden; de TickTick-weergave over de hele hoogte.
 */
export function NotesApp({
  databaseId,
  initial: start,
  todo: packedTodo,
  calendar: packedCalendar,
  extraPreviews,
  assigned: assignedInitial,
  shared: sharedInitial,
  showAssigned: showInitial,
  personal,
  alleenNotities = false,
  itemLinks: itemLinksInitial = {},
  initialReminders,
  initialSelected,
  initialList,
  initialPrefs,
}: {
  databaseId: string;
  initial: InitialBoard;
  todo: InitialBoard | null;
  calendar: InitialBoard | null;
  extraPreviews?: Record<string, string>;
  assigned: ListSnapshot<NoteItem>;
  /** Gedeelde notities (met jou gedeeld, en welke van je eigen items gedeeld zijn). */
  shared: Pick<SharedSource, "items" | "mine" | "people">;
  showAssigned: boolean;
  /** Je eigen Notities (dan horen To Do, Kalender en toegewezen taken erbij). */
  personal: boolean;
  /** Labs-flag alleen-notities: alleen je notities en wat met je gedeeld is; je to-do's staan in Mijn werk. */
  alleenNotities?: boolean;
  /** To-do's bij een item (1.50): per eigen to-do het item waar hij bij hoort. */
  itemLinks?: Record<string, { id: string; title: string }>;
  initialReminders?: NotesProps["initialReminders"];
  initialSelected: string | null;
  initialList: string | null;
  initialPrefs?: NotesProps["initialPrefs"];
}) {
  const initial = useMemo(() => unpackBoard(start), [start]);
  const todoInitial = useMemo(() => packedTodo && unpackBoard(packedTodo), [packedTodo]);
  const calendarInitial = useMemo(() => packedCalendar && unpackBoard(packedCalendar), [packedCalendar]);
  const api = useDatabase(databaseId, initial);
  // Hooks altijd in dezelfde volgorde: zonder To Do of Kalender een lege, ongebruikte bron.
  const todoApi = useDatabase(todoInitial?.id ?? EMPTY, todoInitial ?? undefined, { enabled: Boolean(todoInitial) });
  const calendarApi = useDatabase(calendarInitial?.id ?? `${EMPTY.slice(0, -1)}1`, calendarInitial ?? undefined, { enabled: Boolean(calendarInitial) });
  const data = api.data ?? initial;
  const view = useMemo(() => notesViewOf(data.schema), [data.schema]);

  const source = (listId: string, base: DatabaseData | null, a: DatabaseApi, fallback: string): TodoSource | null => {
    const d = base ? (a.data ?? base) : null;
    return d
      ? { listId, api: a, databaseId: d.id, title: d.title || fallback, schema: d.schema, rows: d.rows, editable: d.canEdit, schemaEditable: Boolean(d.canEditSchema), previews: extraPreviews }
      : null;
  };
  const todo = source(TODO_LIST, todoInitial, todoApi, "To Do");
  const calendar = source(CALENDAR_LIST, calendarInitial, calendarApi, "Kalender en taken");
  const sources = useMemo(() => [todo, calendar].filter((x): x is TodoSource => Boolean(x)), [todo?.rows, todo?.schema, calendar?.rows, calendar?.schema]); // eslint-disable-line react-hooks/exhaustive-deps

  // Toegewezen taken: van de server (ze staan in allerlei databases), elke minuut en bij terugkomen bijgewerkt.
  const [show, setShow] = useState(showInitial);
  const { items: assigned, begin: beginAssigned } = useListSnapshot(assignedInitial);
  const reloadAssigned = useCallback(async () => {
    try {
      const request = beginAssigned();
      request.apply(await getAssignedTasks(request.version));
    } catch {
      /* volgende keer opnieuw */
    }
  }, [beginAssigned]);
  const onToggle = useCallback(
    async (on: boolean) => {
      setShow(on);
      try {
        await setShowAssigned(on);
        if (on) await reloadAssigned();
        showToast(t(on ? "toegewezen.aan" : "toegewezen.uit"));
      } catch {
        setShow(!on);
        showToast("Opslaan is niet gelukt. Probeer het opnieuw.", { error: true });
      }
    },
    [reloadAssigned],
  );
  const assignedSource = useMemo<AssignedSource | undefined>(() =>
    personal ? { show, items: assigned, previews: extraPreviews, reload: reloadAssigned, onToggle } : undefined,
    [personal, show, assigned, extraPreviews, reloadAssigned, onToggle]);

  // Gedeelde notities: ook van de server, mee met de toegewezen taken bijgewerkt.
  const [shared, setShared] = useState(sharedInitial);
  const [sharedPreviews, setSharedPreviews] = useState<Record<string, string>>({});
  const applyShared = useCallback(({ items, mine, people, previews }: Awaited<ReturnType<typeof getSharedNotes>>) => {
    setShared(prev => keepIfEqual(prev, { items, mine, people }));
    setSharedPreviews(prev => keepIfEqual(prev, previews));
  }, []);
  const reloadShared = useCallback(async () => {
    try {
      applyShared(await getSharedNotes());
    } catch {
      /* volgende keer opnieuw */
    }
  }, [applyShared]);
  const refreshSources = useCallback(async () => {
    const request = beginAssigned();
    const { assigned, shared, reminders } = await refreshPersonalNotes(show, request.version);
    request.apply(assigned);
    if (shared) applyShared(shared);
    return reminders;
  }, [beginAssigned, applyShared, show]);
  const sharedSource = useMemo<SharedSource | undefined>(() =>
    personal ? { items: shared.items, mine: shared.mine, people: shared.people, previews: { ...extraPreviews, ...sharedPreviews }, reload: reloadShared } : undefined,
    [personal, shared, extraPreviews, sharedPreviews, reloadShared]);

  // To-do's bij een item (1.50): direct bijwerken, met Ongedaan maken; bij een fout terug naar hoe het was.
  const [links, setLinks] = useState(itemLinksInitial);
  const setLink = useCallback(async (todoId: string, title: string, item: { id: string; title: string } | null, undo = true): Promise<void> => {
    let before: { id: string; title: string } | null = null;
    setLinks((cur) => {
      before = cur[todoId] ?? null;
      const next = { ...cur };
      if (item) next[todoId] = item;
      else delete next[todoId];
      return next;
    });
    const restore = (to: { id: string; title: string } | null) =>
      setLinks((cur) => {
        const next = { ...cur };
        if (to) next[todoId] = to;
        else delete next[todoId];
        return next;
      });
    const r = await setTodoItem(todoId, item?.id ?? null).catch(() => null);
    const was = before as { id: string; title: string } | null;
    if (!r?.ok) {
      restore(was);
      showToast(r?.error ?? t("bijItem.nietGelukt"), { error: true });
      return;
    }
    if (!undo) return;
    const titel = title || "Naamloos";
    showToast(item ? t("bijItem.gezet", { titel, item: item.title }) : t("bijItem.losGemaakt", { titel }), {
      action: { label: t("ongedaan"), run: () => void setLink(todoId, title, was, false) },
    });
  }, []);
  const itemLinksSource: ItemLinksSource | undefined = personal ? { links, set: setLink } : undefined;

  const error = api.error ?? (todoInitial ? todoApi.error : null) ?? (calendarInitial ? calendarApi.error : null);
  return (
    <>
      {error && (
        <p className="db-error notes-error" role="alert">
          {error}{" "}
          <button type="button" className="btn ghost small" onClick={() => (api.setError(null), todoApi.setError(null), calendarApi.setError(null))}>
            Sluiten
          </button>
        </p>
      )}
      <TickTickView
        mode="full"
        alleenNotities={alleenNotities}
        api={api}
        databaseId={databaseId}
        databaseTitle={data.title}
        schema={data.schema}
        view={view}
        rows={data.rows}
        editable={data.canEdit}
        schemaEditable={Boolean(data.canEditSchema)}
        previews={data.previews}
        sources={sources}
        assigned={assignedSource}
        shared={sharedSource}
        itemLinks={itemLinksSource}
        initialReminders={initialReminders}
        refreshSources={personal ? refreshSources : undefined}
        initialSelected={initialSelected}
        initialList={initialList}
        initialPrefs={initialPrefs}
      />
      <footer className="notes-foot muted">
        <WorkspaceLink href={`/p/${databaseId}`}>
          <Database aria-hidden /> {t("notities.openDatabase", { naam: data.title || t("notities.naam") })}
        </WorkspaceLink>
        <ul aria-label={t("notities.sneltoetsen")}>
          {data.canEdit && <li title={alleenNotities ? undefined : t("notities.snelUitleg")}><kbd>T</kbd> {t("notities.snel")}</li>}
          <li><kbd>↑↓</kbd> {t("notities.wisselen")}</li>
          {!alleenNotities && <li><kbd>{t("notities.spatie")}</kbd> {t("notities.afvinken")}</li>}
          <li><kbd>Esc</kbd> {t("notities.terug")}</li>
        </ul>
      </footer>
    </>
  );
}
