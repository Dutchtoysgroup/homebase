import { notFound } from "next/navigation";
import { AccessError } from "@/lib/access";
import { getDatabase, rowPreviews } from "@/lib/databases";
import { assignedItems, notesDatabaseFor, sharedNotes } from "@/lib/notes";
import { personalDatabases } from "@/lib/personal";
import { requireUser } from "@/lib/session";
import { NotesApp } from "@/components/database/NotesApp";

export const metadata = { title: "Notities & taken" };

const UUID = /^[0-9a-f-]{36}$/i;
const LIST = /^(all|today|week|inbox|pinned|assigned|shared|done|todo|calendar|(list|folder):[A-Za-z0-9_-]{1,40})$/;

/**
 * Notities & taken: je ene plek voor notities en taken, in de stijl van TickTick. Standaard je eigen Notities, met
 * (bij oudere werkplekken) je To Do en Kalender en taken als lijsten, en taken van borden en gedeelde databases waar
 * je bij staat (instelling, standaard aan). ?db= opent een andere notitiedatabase, ?notitie= een item, ?lijst= een lijst.
 */
export default async function NotesPage({ searchParams }: { searchParams: Promise<{ db?: string; notitie?: string; lijst?: string }> }) {
  const user = await requireUser();
  const params = await searchParams;
  const requested = params.db && UUID.test(params.db) ? params.db : null;
  let databaseId: string;
  try {
    databaseId = await notesDatabaseFor(user, requested);
  } catch (e) {
    if (e instanceof AccessError) notFound();
    throw e;
  }
  const personal = requested ? null : await personalDatabases(user);
  const [data, todo, calendar, assigned, shared] = await Promise.all([
    getDatabase(user, databaseId),
    personal?.todo ? getDatabase(user, personal.todo).catch(() => null) : null,
    personal?.calendar ? getDatabase(user, personal.calendar).catch(() => null) : null,
    personal?.showAssigned ? assignedItems(user).catch(() => []) : [],
    // Gedeelde notities (slimme lijst Gedeeld): alleen bij je eigen Notities.
    personal ? sharedNotes(user).catch(() => ({ items: [], mine: {} })) : { items: [], mine: {} },
  ]);
  const extraPreviews = await rowPreviews([...(todo?.rows ?? []), ...(calendar?.rows ?? []), ...assigned, ...shared.items].map((r) => r.id));
  const all = [...data.rows, ...(todo?.rows ?? []), ...(calendar?.rows ?? []), ...assigned, ...shared.items];
  const selected = params.notitie && UUID.test(params.notitie) && all.some((r) => r.id === params.notitie) ? params.notitie : null;
  return (
    <article className="notes-page">
      <h1 className="sr-only">Notities &amp; taken</h1>
      <NotesApp
        databaseId={databaseId}
        initial={data}
        todo={todo}
        calendar={calendar}
        extraPreviews={extraPreviews}
        assigned={assigned}
        shared={shared}
        showAssigned={Boolean(personal?.showAssigned)}
        personal={!requested}
        initialSelected={selected}
        initialList={params.lijst && LIST.test(params.lijst) ? params.lijst : null}
      />
    </article>
  );
}
